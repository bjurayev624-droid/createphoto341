"use strict";

require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");

// Bot tokenini tekshirish
const token = process.env.BOT_TOKEN;
if (!token) {
    console.error("XATOLIK: .env faylida BOT_TOKEN topilmadi!");
    process.exit(1);
}

/**
 * IPv6 muammosini hal qilish uchun maxsus options.
 * Windows va ayrim provayderlarda Telegram API IPv6 orqali ulanishda ETIMEDOUT beradi.
 * Agent options orqali IPv4 majburlanadi.
 */
const botOptions = {
    polling: true,
    request: {
        agentOptions: {
            family: 4 // Faqat IPv4 ulanishini majburlash
        }
    }
};

const bot = new TelegramBot(token, botOptions);

// Foydalanuvchilar uchun Cooldown (15 soniya) saqlash
const cooldowns = new Map();
const COOLDOWN_TIME = 15000; 

// --- Yordamchi Funksiyalar ---

/**
 * Ma'lum vaqt kutish (Retry mantiqi uchun)
 */
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Pollinations URL manzili yaratish
 */
function buildImageUrl(prompt) {
    const seed = Math.floor(Math.random() * 1000000);
    const cleanPrompt = encodeURIComponent(prompt.trim());
    return `https://image.pollinations.ai/prompt/${cleanPrompt}?width=1024&height=1024&seed=${seed}&nologo=true&enhance=true`;
}

/**
 * Rasm Bufferini olish (Retry mexanizmi bilan)
 */
async function generateImageBuffer(prompt, retries = 3) {
    const url = buildImageUrl(prompt);
    
    for (let i = 0; i < retries; i++) {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
            if (!response.ok) throw new Error(`HTTP xato: ${response.status}`);
            
            const arrayBuffer = await response.arrayBuffer();
            return Buffer.from(arrayBuffer);
        } catch (error) {
            console.error(`Urinish ${i + 1} muvaffaqiyatsiz: ${error.message}`);
            if (i === retries - 1) throw error;
            await sleep(3000 * (i + 1)); // Har safar kutish vaqtini oshirish
        }
    }
}

/**
 * Cooldown tekshiruvi
 */
function checkCooldown(userId) {
    const now = Date.now();
    if (cooldowns.has(userId)) {
        const expirationTime = cooldowns.get(userId) + COOLDOWN_TIME;
        if (now < expirationTime) {
            const timeLeft = Math.ceil((expirationTime - now) / 1000);
            return timeLeft;
        }
    }
    cooldowns.set(userId, now);
    return 0;
}

/**
 * Asosiy Prompt ishlovchisi
 */
async function handlePrompt(msg, prompt) {
    const chatId = msg.chat.id;
    const userId = msg.from.id;

    if (!prompt || prompt.length < 3) {
        return bot.sendMessage(chatId, "⚠️ Iltimos, batafsilroq prompt yuboring (kamida 3 ta harf).");
    }

    const timeLeft = checkCooldown(userId);
    if (timeLeft > 0) {
        return bot.sendMessage(chatId, `⏳ Biroz kuting. Keyingi rasm uchun ${timeLeft} soniya bor.`);
    }

    const statusMsg = await bot.sendMessage(chatId, "🎨 Rasm tayyorlanmoqda, iltimos kuting...");

    try {
        const imageBuffer = await generateImageBuffer(prompt);
        
        await bot.sendPhoto(chatId, imageBuffer, {
            caption: `✅ Tayyor! \nPrompt: ${prompt.substring(0, 500)}`,
            reply_to_message_id: msg.message_id
        });

    } catch (error) {
        console.error("Rasm yuborishda xatolik:", error.message);
        bot.sendMessage(chatId, "❌ Uzr, rasmni generatsiya qilishda xatolik yuz berdi. Keyinroq qayta urinib ko'ring.");
    } finally {
        bot.deleteMessage(chatId, statusMsg.message_id).catch(() => {});
    }
}

// --- Bot Komandalari ---

bot.onText(/\/start/, (msg) => {
    bot.sendMessage(msg.chat.id, "Assalomu alaykum! Men Pollinations AI botiman. \nMenga matn yuboring yoki /img buyrug'idan foydalaning, men sizga rasm chizib beraman.");
});

bot.onText(/\/help/, (msg) => {
    bot.sendMessage(msg.chat.id, "Botdan foydalanish:\n1. Shunchaki rasm ta'rifini yuboring.\n2. Yoki /img <ta'rif> komandasini ishlating.\n\nHar bir rasm orasida 15 soniya kutish kerak.");
});

bot.onText(/\/img (.+)/, (msg, match) => {
    handlePrompt(msg, match[1]);
});

// Komandasiz kelgan barcha matnlarni prompt sifatida qabul qilish
bot.on("message", (msg) => {
    if (msg.text && !msg.text.startsWith("/")) {
        handlePrompt(msg, msg.text);
    }
});

// --- Xatolarni boshqarish ---

bot.on("polling_error", (error) => {
    console.error(`[Polling Error] Kod: ${error.code} | Xabar: ${error.message}`);
});

process.on("unhandledRejection", (reason, promise) => {
    console.error("Unhandled Rejection at:", promise, "reason:", reason);
});

process.on("uncaughtException", (error) => {
    console.error("Uncaught Exception:", error);
});

console.log("🚀 Bot muvaffaqiyatli ishga tushdi (IPv4 majburlandi)...");