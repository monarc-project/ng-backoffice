const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const {chromium} = require('@playwright/test');
const root = path.resolve(__dirname, '..');
const source = readFileSync(path.join(root, 'src/BackofficeApp.js'), 'utf8');

test('FO and BO on one origin retain independent authentication and language preferences', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const context = await browser.newContext();
    await context.route('http://monarc.test/**', route => route.fulfill({
        contentType: 'text/html', body: '<!doctype html><html><body></body></html>'
    }));
    const fo = await context.newPage();
    const bo = await context.newPage();
    for (const [page, url] of [[fo, '/'], [bo, '/bo/']]) {
        await page.goto('http://monarc.test' + url);
        await page.addScriptTag({path: path.join(root, 'node_modules/angular/angular.js')});
        await page.addScriptTag({path: path.join(root, 'node_modules/angular-local-storage/dist/angular-local-storage.js')});
    }
    await fo.evaluate(() => {
        angular.module('FOStorage', ['LocalStorageModule']);
        window.storage = angular.injector(['ng', 'FOStorage']).get('localStorageService');
        storage.set('auth_token', 'fo-token');
        storage.set('uid', 11);
        storage.set('uiLanguage', 'fr');
    });
    await bo.evaluate(source => {
        const original = angular.module;
        let definition;
        const registration = {config(value) { definition = value; return this; }, run() { return this; }};
        angular.module = () => registration;
        window.eval(source);
        angular.module = original;
        angular.module('BOStorage', ['LocalStorageModule']).config(['localStorageServiceProvider', provider => {
            const theme = {primaryPalette() { return this; }, accentPalette() { return this; }};
            const state = {state() { return this; }};
            // Execute the application's complete configuration with the real storage provider.
            definition.at(-1)(
                {theme: () => theme}, state, {otherwise() {}}, provider,
                {interceptors: []}, {setOptions() {}}, {factory() {}}, value => value,
                {disableWarnings() {}}, {hashPrefix() {}}
            );
        }]);
        window.storage = angular.injector(['ng', 'BOStorage']).get('localStorageService');
    }, source);
    assert.equal(await bo.evaluate(() => storage.get('auth_token')), null);
    await bo.evaluate(() => {
        storage.set('auth_token', 'bo-token');
        storage.set('uid', 22);
        storage.set('uiLanguage', 'en');
    });
    assert.deepEqual(await fo.evaluate(() => [storage.get('auth_token'), storage.get('uid'), storage.get('uiLanguage')]),
        ['fo-token', 11, 'fr']);
    assert.deepEqual(await bo.evaluate(() => [storage.get('auth_token'), storage.get('uid'), storage.get('uiLanguage')]),
        ['bo-token', 22, 'en']);
    await bo.evaluate(() => storage.set('auth_token', null));
    assert.equal(await fo.evaluate(() => storage.get('auth_token')), 'fo-token');
    assert.equal(await bo.evaluate(() => storage.get('auth_token')), null);
});
