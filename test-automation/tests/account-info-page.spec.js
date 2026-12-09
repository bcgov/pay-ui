/**
 * ============================================================================
 * Account Info Page Tests
 * ============================================================================
 *
 * File: tests/account-Info-page.spec.js
 * Purpose: End-to-end regression tests for Account Info page
 * Created: February 17, 2026
 * author: Anish Batra
 * Tagged: @regression (runs in npm run e2e:regression:test)
 *
 * Description:
 *   This test suite validates the Account Info page functionality including:
 *   - Page navigation and URL verification
 *   - Element visibility (deactivate button)
 * ============================================================================
 */

import { test } from '../fixtures.js'

test.describe('Account Info Page Tests', () => {

  //use login type as bcsc to run this test
  test('should display account info page correctly @regression', async ({ page,accountInfoPage }) => {
    await page.goto(process.env.BASE_URL,{timeout: 180000})
    console.log('Test: Current URL before navigation:', page.url())
    console.log('Test: Cookies loaded:', (await page.context().cookies()).length)
    await accountInfoPage.accountInfo()
  })
  //test.use({ storageState: { cookies: [], origins: [] } })
  test.only('display account info page correctly with idir @regression', async ({ page,accountInfoPage,loginPage }) => {
    await page.goto(process.env.BASE_URL,{timeout: 180000})
    console.log('Test: Current URL before navigation:', page.url())
    console.log('Test: Cookies loaded:', (await page.context().cookies()).length)
    // await loginPage.loginWithIDIR(process.env.TEST_USERNAME_BCSC_IDIR, process.env.TEST_PASSWORD_BCSC_IDIR)
    // await page.waitForTimeout(5000)
    await accountInfoPage.accountInfoWithIDIR()
  })
})