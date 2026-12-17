require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Client, GatewayIntentBits } = require("discord.js");
const axios = require("axios");
const express = require("express");

// ======================
// EXPRESS SERVER (WAJIB UNTUK RENDER)
// ======================
const app = express();
const PORT = process.env.PORT || 3000;

app.get("/", (req, res) => {
    res.send("🟢 Jokodeh Bot is alive");
});

app.listen(PORT, () => {
    console.log(`🌐 Web server running on port ${PORT}`);
});

// ======================
// DISCORD BOT
// ======================

// Konfigurasi cache history chat per channel (disimpan di folder ./cache)
const CACHE_DIR = path.join(__dirname, "cache");
const BOT_STATE_FILE = path.join(CACHE_DIR, "bot-state.json");
const MAX_HISTORY = 20;

fs.mkdirSync(CACHE_DIR, { recursive: true });

function loadBotState() {
    try {
        const raw = fs.readFileSync(BOT_STATE_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return Boolean(parsed?.muted);
    } catch {
        return false;
    }
}

async function saveBotState(muted) {
    await fs.promises.mkdir(CACHE_DIR, { recursive: true });
    await fs.promises.writeFile(
        BOT_STATE_FILE,
        JSON.stringify({ muted: Boolean(muted) }, null, 2),
        "utf8"
    );
}

let isMuted = loadBotState();

function getHistoryFilePath(channelId) {
    const safeId = String(channelId).replace(/[^a-zA-Z0-9_-]/g, "");
    return path.join(CACHE_DIR, `${safeId}.json`);
}

async function loadChannelHistory(channelId) {
    try {
        const raw = await fs.promises.readFile(getHistoryFilePath(channelId), "utf8");
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
        if (err.code !== "ENOENT") {
            console.warn(`⚠️ Gagal membaca cache channel ${channelId}:`, err.message);
        }
        return [];
    }
}

async function saveChannelHistory(channelId, history) {
    const trimmed = history.slice(-MAX_HISTORY);
    await fs.promises.mkdir(CACHE_DIR, { recursive: true });
    await fs.promises.writeFile(
        getHistoryFilePath(channelId),
        JSON.stringify(trimmed, null, 2),
        "utf8"
    );
}

// Daftar Channel ID yang diizinkan (pisahkan dengan koma di .env)
const allowedChannelIds = new Set(
    (process.env.ALLOWED_CHANNEL_IDS || "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
);

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
    ],
});

const slashCommands = [
    {
        name: "gamboljanganbrisik",
        description: "Matikan bot supaya berhenti membalas chat",
    },
    {
        name: "gambolbrisiksana",
        description: "Aktifkan lagi bot supaya membalas chat",
    },
];

client.once("ready", async () => {
    console.log(`✅ Bot login sebagai ${client.user.tag}`);
    if (allowedChannelIds.size === 0) {
        console.warn("⚠️ ALLOWED_CHANNEL_IDS kosong! Bot tidak akan merespons channel mana pun.");
    } else {
        console.log(`📡 Aktif di ${allowedChannelIds.size} channel: ${[...allowedChannelIds].join(", ")}`);
    }
    console.log(`🔊 Status bot: ${isMuted ? "DIAM (muted)" : "AKTIF"}`);

    try {
        // Daftar per-guild supaya slash command langsung muncul instan
        await client.application.commands.set([]);
        for (const guild of client.guilds.cache.values()) {
            await guild.commands.set(slashCommands);
        }
        console.log("⚡ Slash command /gamboljanganbrisik & /gambolbrisiksana terdaftar di semua server");
    } catch (err) {
        console.error("❌ Gagal mendaftarkan slash command:", err.message);
    }
});

client.on("guildCreate", async (guild) => {
    try {
        await guild.commands.set(slashCommands);
    } catch (err) {
        console.error(`❌ Gagal daftar command di server ${guild.name}:`, err.message);
    }
});

client.on("interactionCreate", async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === "gamboljanganbrisik") {
        isMuted = true;
        await saveBotState(true);
        await interaction.reply("Oke deh, gue diem dulu 🤐");
        console.log(`🔇 Bot dimatikan oleh ${interaction.user.tag}`);
    } else if (interaction.commandName === "gambolbrisiksana") {
        isMuted = false;
        await saveBotState(false);
        await interaction.reply("Gas, gue balik lagi nih 😎");
        console.log(`🔊 Bot diaktifkan oleh ${interaction.user.tag}`);
    }
});

client.on("messageCreate", async (message) => {
    if (message.author.bot) return;

    const cmd = message.content.trim().toLowerCase();
    if (cmd === "/gamboljanganbrisik") {
        isMuted = true;
        await saveBotState(true);
        await message.channel.send("Oke deh, gue diem dulu 🤐");
        console.log(`🔇 Bot dimatikan oleh ${message.author.tag}`);
        return;
    }
    if (cmd === "/gambolbrisiksana") {
        isMuted = false;
        await saveBotState(false);
        await message.channel.send("Gas, gue balik lagi nih 😎");
        console.log(`🔊 Bot diaktifkan oleh ${message.author.tag}`);
        return;
    }

    if (!allowedChannelIds.has(message.channelId)) return;
    if (isMuted) return;

    try {
        const userInput = message.content.trim();
        if (!userInput) return;

        const authorName =
            message.member?.displayName ||
            message.author.globalName ||
            message.author.username;

        console.log(`📨 [#${message.channel?.name || message.channelId}] ${message.author.tag}: ${userInput}`);

        if (!process.env.OPENROUTER_API_KEY) {
            throw new Error("OPENROUTER_API_KEY tidak ditemukan");
        }

        // Ambil history channel dari cache file
        const channelHistory = await loadChannelHistory(message.channelId);
        channelHistory.push({ role: "user", content: `${authorName}: ${userInput}` });

        // 🔥 Batasi history maksimal MAX_HISTORY pesan
        const trimmedHistory = channelHistory.slice(-MAX_HISTORY);

        const response = await axios.post(
            "https://openrouter.ai/api/v1/chat/completions",
            {
                model: "google/gemini-3.1-flash-lite-preview",
                messages: [
                    {
                        role: "system",
                        content:
                            "Namu kamu gambol, gausah perkenalan, tugas kamu pokoknya balesin chat orang-orang aja deh, pakai bahasa anak muda gen z, tapi gak norak dan berlebihan, soalnya kamu cool tapi kocak, jangan pakai gue, lu, janan ngengas mulu, sama chatnya pendek pendek aja, tapi enggak ngegas, enggak marah, woles chill aja",
                    },
                    ...trimmedHistory,
                ],
                max_tokens: 500,
            },
            {
                headers: {
                    Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
                    "Content-Type": "application/json",
                },
            }
        );

        const aiReply = response.data?.choices?.[0]?.message?.content;

        if (!aiReply) {
            console.error("Response invalid:", response.data);
            throw new Error("Response API tidak valid");
        }

        // Simpan jawaban AI ke cache file
        trimmedHistory.push({ role: "assistant", content: aiReply });
        await saveChannelHistory(message.channelId, trimmedHistory);

        let reply = aiReply;

        // Discord limit 2000 karakter
        if (reply.length > 1990) {
            reply = reply.substring(0, 1990) + "...";
        }

        await message.channel.send(reply);
        console.log("✅ Pesan dikirim");
    } catch (err) {
        console.error("❌ Error:", err.message);
        if (err.response?.status) {
            console.error(`HTTP ${err.response.status}:`, err.response.data);
        }

        message.channel.send("Error bro 😅");
    }
});

client.login(process.env.DISCORD_TOKEN);