import { expect, test } from '@playwright/test'
import { phone, login, tester } from './helpers'

test('Elfmeterschießen: wischen, Serie, aussteigen oder verschießen', async ({ browser }) => {
  test.setTimeout(240_000)
  const A = await phone(browser), p = A.page
  await login(p, tester())
  await p.getByTestId('nav-Casino').click()
  await p.getByTestId('casino-penalty').click()
  await expect(p.getByTestId('elfmeter')).toHaveAttribute('data-ready', 'true', { timeout: 90_000 })
  await p.getByTestId('spin').click()
  await expect(p.getByTestId('cashout')).toBeVisible()
  await expect(p.getByTestId('cashout')).toBeDisabled()
  await p.getByTestId('elf-art-0').click()
  // Wischen vom Ball in die linke Ecke
  const b = (await p.getByTestId('elf-feld').boundingBox())!
  await p.mouse.move(b.width * .48, b.height * .72); await p.mouse.down(); await p.mouse.move(b.width * .25, b.height * .52, { steps: 8 }); await p.mouse.up()
  await expect(p.getByTestId('elf-ansage')).toContainText(/TOOOR|GEHALTEN|PFOSTEN|DRÜBER|VORBEI/, { timeout: 90_000 })
  if (await p.getByTestId('cashout').isVisible()) {
    await expect(p.getByTestId('elf-tore')).toContainText('1')
    await p.getByTestId('cashout').click()
    await expect(p.getByTestId('elf-ansage')).toContainText('+24')
  } else await expect(p.getByTestId('elf-ansage')).toContainText('20 Coins weg')
  await expect(p.getByTestId('spin')).toContainText('NOCHMAL')
  // Seite neu laden mit offener Runde: geht weiter
  await p.getByTestId('spin').click(); await expect(p.getByTestId('cashout')).toBeVisible()
  await p.reload(); await expect(p.getByTestId('cashout')).toBeVisible({ timeout: 90_000 })
  await A.ctx?.close?.()
})
