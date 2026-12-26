import { expect, test, type BrowserContext, type Page } from '@playwright/test'

import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './env.ts'
import { createAccount, createQuiz, importQuestions, newScreen, optionText, questionText, signIn, uniq } from './helpers.ts'

// Keşfet uçtan uca (docs/EXPLORE.md): A paylaşır → B bulur, cevapları görür, kopyalar, bildirir → site sahibi kaldırır → A bildirimi ve kilidi görür.
test('paylaşılan quiz bulunur, kopyalanır, bildirilir; site sahibi kaldırınca sahibi sebebi ve kilidi görür', async ({ browser, request }) => {
  const id = uniq()
  const title = `Shared ${id}`
  const [sharer, finder] = [await createAccount(request, `Sharer ${id}`), await createAccount(request, `Finder ${id}`)]
  const quizId = await createQuiz(request, title, sharer.token)
  await importQuestions(request, quizId, 3, sharer.token)

  const contexts: BrowserContext[] = []
  const studio = async (email: string, password: string): Promise<Page> => {
    const ctx = await newScreen(browser)
    contexts.push(ctx)
    const page = await ctx.newPage()
    await signIn(page, email, password)
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
    return page
  }
  try {
    // A: ayarlardan paylaşır.
    const a = await studio(sharer.email, sharer.password)
    await a.goto(`/studio/quizzes/${quizId}/settings`)
    const sharing = a.getByRole('region', { name: 'Sharing' })
    await sharing.getByRole('radio', { name: /^Public/ }).check()
    await sharing.getByLabel('Category').selectOption({ label: 'Science' })
    await sharing.getByLabel('Audience').selectOption({ label: 'Everyone' })
    await sharing.getByRole('button', { name: 'Save sharing' }).click()
    await expect(sharing.getByText('Live in Explore')).toBeVisible()

    // B: arar, cevapları ancak isteyince görür.
    const b = await studio(finder.email, finder.password)
    await b.getByRole('link', { name: 'Explore', exact: true }).click()
    await b.getByLabel('Search quizzes or accounts').fill(title)
    const list = b.getByRole('list', { name: 'Explore' })
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expect(list).toContainText(sharer.name)
    const answers: string[] = []
    b.on('request', (r) => {
      if (r.url().endsWith('/answers')) answers.push(r.url())
    })
    await list.getByRole('link', { name: title }).click()
    await expect(b.getByRole('heading', { name: new RegExp(questionText(1)) })).toBeVisible()
    await expect(b.getByText('Correct', { exact: true })).toHaveCount(0)
    expect(answers).toEqual([])
    await b.getByRole('button', { name: 'Show answers' }).click()
    await expect(b.getByText('Correct', { exact: true })).toHaveCount(3)
    await expect(b.getByRole('listitem').filter({ hasText: optionText(1, 'A') }).last()).toContainText('Correct')

    // B: iki soruyu kendi adıyla yeni quize kopyalar.
    await b.getByRole('checkbox', { name: 'Select question 1' }).check()
    await b.getByRole('checkbox', { name: 'Select question 3' }).check()
    await b.getByRole('button', { name: 'Add to my quizzes' }).last().click()
    const dialog = b.getByRole('dialog')
    await dialog.getByLabel('Name of the new quiz').fill(`Mine ${id}`)
    await dialog.getByRole('button', { name: 'Add questions' }).click()
    await expect(dialog).toContainText('2 questions were copied.')
    const copyPath = (await dialog.getByRole('link', { name: 'Open the quiz' }).getAttribute('href')) ?? ''
    await dialog.getByRole('button', { name: 'Close' }).click()

    // B: bildirir.
    await b.getByRole('button', { name: 'Report', exact: true }).click()
    await dialog.getByRole('radio', { name: 'Copyright' }).check()
    await dialog.getByLabel('Note (optional)').fill('Taken from a test book')
    await dialog.getByRole('button', { name: 'Report' }).click()
    await expect(b.getByText('Your report was received.')).toBeVisible()

    // Site sahibi: bildireni görür, sebep ve notla kaldırır.
    const owner = await studio(E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD)
    await owner.goto('/studio/admin?bolum=bildirilenler')
    const row = owner.getByRole('list', { name: 'Reported quizzes' }).getByRole('listitem').filter({ has: owner.getByRole('heading', { name: title }) })
    await expect(row).toContainText(`Copyright: Taken from a test book · ${finder.name}`)
    await row.getByRole('button', { name: 'Remove from Explore' }).click()
    const removal = owner.getByRole('dialog')
    await removal.getByRole('radio', { name: 'Copyright' }).check()
    await removal.getByLabel('Note (optional)').fill('Please use your own questions')
    await removal.getByRole('button', { name: 'Remove from Explore' }).click()
    await expect(row).toHaveCount(0)
    await owner.getByRole('tab', { name: 'Removed' }).click()
    await expect(owner.getByRole('heading', { name: title })).toBeVisible()

    // B: quiz Keşfet'ten gider, kopyası kalır.
    await b.reload()
    await expect(b.getByRole('heading', { name: 'This quiz is no longer in Explore.' })).toBeVisible()
    await b.goto(copyPath)
    await expect(b.getByRole('heading', { name: `Mine ${id}` })).toBeVisible()

    // A: zilde bildirimi görür, ayarda quiz kilitlidir.
    await a.reload()
    await a.getByRole('button', { name: /unread/ }).click()
    const removedNote = a.getByRole('link', { name: /Your quiz was removed from Explore/ })
    await expect(removedNote).toContainText('Copyright')
    await removedNote.click()
    await expect(sharing.getByText('This quiz was removed from Explore.')).toBeVisible()
    await expect(sharing).toContainText('Please use your own questions')
    await expect(sharing.getByRole('radio')).toHaveCount(0)
  } finally {
    for (const ctx of contexts) await ctx.close()
  }
})
