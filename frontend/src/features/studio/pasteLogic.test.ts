import { expect, it } from 'vitest'

import { parseQuestions, pasteProblem, questionsCsvFile, questionsText } from './pasteLogic'

const short = (s: string): string[] => parseQuestions(s).map((q) => `${q.text}|${q.options.join('/')}|${String(q.correct)}`)

it.each([
  ['alt alta şıklar ve cevap satırı', '1. Başkent?\nA) İstanbul\nB) Ankara\nCevap: B', ['Başkent?|İstanbul/Ankara|1']],
  ['aynı satırda şıklar', '2) Memeli?\nA) Yunus  B) Köpek balığı  C) Penguen', ['Memeli?|Yunus/Köpek balığı/Penguen|null']],
  ['yıldız ve (doğru) işareti', 'Kaç?\na. 50\n*b. 100\n\nKim?\nA) Ali (doğru)\nB) Can', ['Kaç?|50/100|1', 'Kim?|Ali/Can|0']],
  ['sondaki anahtar', '1. X?\nA) a1\nB) b1\n2. Y?\nA) a2\nB) b2\nCevap anahtarı:\n1-B 2-A', ['X?|a1/b1|1', 'Y?|a2/b2|0']],
  ['WhatsApp dökümü', '[12.03.2026 14:05] Ayşe: 1. Renk?\n[12.03.2026 14:05] Ayşe: A) Mavi\n[12.03.2026 14:06] Ayşe: B) Sarı\n[12.03.2026 14:06] Ayşe: Cevap: A', ['Renk?|Mavi/Sarı|0']],
  ['İngilizce', 'Question 1: Capital?\nA) Rome\nB) Oslo\nAnswer: B', ['Capital?|Rome/Oslo|1']],
  ['alt satıra taşan metin', '1. Uzun\nsoru?\nA) Bir\nşık\nB) İki', ['Uzun soru?|Bir şık/İki|null']],
  ['boş', '  \n', []],
])('%s', (_n, source, want) => {
  expect(short(source)).toEqual(want)
})

it('eksikler bulunur; kalan metin aynı sorulara ayrılır; CSV tırnakları kaçırır', async () => {
  const [full, noAnswer, oneOption] = parseQuestions('1. "Ne"?\nA) a, b\nB) c\nCevap: A\n2. Z?\nA) a\nB) b\n3. T?\nA) a')
  if (full === undefined || noAnswer === undefined || oneOption === undefined) throw new Error('3 soru beklenirdi')
  expect([full, noAnswer, oneOption].map(pasteProblem)).toEqual([null, 'correct', 'options'])
  expect(pasteProblem({ ...full, text: 'x'.repeat(501) })).toBe('too_long')
  expect(short(questionsText([noAnswer, oneOption]))).toEqual(['Z?|a/b|null', 'T?|a|null'])
  expect(await questionsCsvFile([full], 'tr').text()).toBe('text_tr,option1_tr,option2_tr,option3_tr,option4_tr,option5_tr,option6_tr,correct\n"""Ne""?","a, b","c","","","","",A')
})
