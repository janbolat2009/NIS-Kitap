// Synthetic quiz bank for the tests (not the real questions or key).
export function exampleBank() {
  const letters = ['A', 'B', 'C', 'D'];
  const questions = [];
  for (let i = 1; i <= 10; i += 1) {
    questions.push({
      id: `mcq_${String(i).padStart(2, '0')}`,
      type: 'mcq',
      number: i,
      level: i <= 5 ? 'medium' : 'hard',
      prompt: `Тест сұрағы ${i}?`,
      options: letters.map((l) => ({ id: l, text: `Нұсқа ${l}${i}` })),
      correct: letters[i % 4],
    });
  }
  for (let i = 1; i <= 10; i += 1) {
    questions.push({
      id: `open_${String(i).padStart(2, '0')}`,
      type: 'open',
      number: 10 + i,
      level: i <= 5 ? 'medium' : 'hard',
      prompt: `Ашық сұрақ ${i}: түсіндір.`,
      reference: `Эталон жауап ${i}`,
      accepted: [`Нұсқа ${i}`],
      evidence: '',
    });
  }
  return {
    format: 'nis-kitap-quiz-bank/1',
    work: { id: 'test-work', title: 'Сынақ шығарма', author: 'Автор', language: 'kk' },
    rubric: {
      open: { 2: 'толық', 1: 'жартылай', 0: 'жоқ' },
      openBands: [{ min: 18, max: 20, text: 'өте жақсы' }, { min: 0, max: 17, text: 'басқа' }],
    },
    questions,
  };
}
