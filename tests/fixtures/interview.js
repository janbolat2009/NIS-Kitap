export function exampleBank() {
  return {
    language: 'ru', sources: ['Учебное издание для эмулятора, главы 1–3'],
    questions: [
      ['fact', 'characters'], ['fact', 'events'], ['fact', 'ending'], ['understanding', 'events'],
      ['understanding', 'causality'], ['interpretation', 'themes'],
    ].map(([kind, topic], index) => ({
      kind, topic, prompts: { ru: `Вопрос номер ${index + 1} по тестовому тексту?`, en: `Question number ${index + 1} about the test text?` },
      criteria: ['Упомянут подтверждённый поступок', 'Названа причина поступка'],
      acceptedAnswers: ['Служебный пример ответа'], source: `Учебное издание, раздел ${index + 1}`,
    })),
  };
}
