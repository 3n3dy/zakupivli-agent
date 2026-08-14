interface Env {
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID: string;
  GEMINI_API_KEY: string;
}

export default {
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(handleTenders(env));
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    await handleTenders(env);
    return new Response("Prozorro agent checked tenders successfully!", { status: 200 });
  },
};

async function handleTenders(env: Env) {
  try {
    const response = await fetch("https://public.api.openprocurement.org/api/2.5/tenders?limit=5");
    if (!response.ok) return;
    
    const data: any = await response.json();
    const tenders = data.data || [];

    const targetCustomers = ["київстар", "розетка", "дарниця", "work.ua"];

    for (const tenderRef of tenders) {
      const detailRes = await fetch(`https://public.api.openprocurement.org/api/2.5/tenders/${tenderRef.id}`);
      if (!detailRes.ok) continue;
      
      const detailData: any = await detailRes.json();
      const tender = detailData.data;

      if (!tender || !tender.procuringEntity) continue;

      const customerName = tender.procuringEntity.name.toLowerCase();
      const isTargetCustomer = targetCustomers.some(c => customerName.includes(c));

      if (isTargetCustomer) {
        const aiSummary = await analyzeWithGemini(tender.title, tender.description || "", env.GEMINI_API_KEY);

        const message = `🔔 *Знайдено тендер від ключового клієнта!*\n\n` +
          `🏢 *Замовник:* ${tender.procuringEntity.name}\n` +
          `📌 *Назва:* ${tender.title}\n` +
          `💰 *Сума:* ${tender.value?.amount || 'Не вказано'} ${tender.value?.currency || 'UAH'}\n\n` +
          `🤖 *Аналіз ШІ:*\n${aiSummary}\n\n` +
          `🔗 [Посилання на тендер](https://prozorro.gov.ua/tender/${tender.id})`;

        await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID, message);
      }
    }
  } catch (error) {
    console.error("Error processing tenders:", error);
  }
}

async function analyzeWithGemini(title: string, description: string, apiKey: string): Promise<string> {
  try {
    const prompt = `Проаналізуй тендер для постачальника оптових замовлень. 
Назва: ${title}
Опис: ${description.slice(0, 500)}
Дай коротке резюме 1-2 речення українською: що це за закупівля і чим вона може бути цікава.`;

    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    });

    if (!res.ok) return "Не вдалося згенерувати аналіз ШІ.";
    const data: any = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || "Без опису.";
  } catch (e) {
    return "Помилка зв'язку з Gemini.";
  }
}

async function sendTelegramMessage(token: string, chatId: string, text: string) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: text,
      parse_mode: "Markdown",
    }),
  });
}