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
const MAX_HISTORY = 35;
const DISCORD_SEED_LIMIT = 15;
const DIRECT_DEBOUNCE_MS = 3500;       // Jeda baca pesan beruntun saat bot dipanggil/di-reply
const OBSERVE_DEBOUNCE_MS = 7500;      // Jeda pantau lebih lama saat chat biasa di channel
const ACTIVE_CONVO_WINDOW_MS = 120000; // 2 menit dianggap masih satu obrolan aktif dgn bot
const LURK_COOLDOWN_MS = 15000;        // Jeda minimal 15 detik antar pengecekan saat mode mantau
const BOSS_ACTIVE_WINDOW_MS = 5 * 60 * 1000;   // 5 menit bot mundur kalau Gambol Asli lagi aktif chat
const BOSS_SILENCE_DURATION_MS = 30 * 60 * 1000; // 30 menit diam kalau disuruh Gambol Asli (atau sampai dipanggil lagi)
const BOT_NAME_REGEX = /\b(gambol|gimbil|pambol)\b/i;
const BOSS_CALL_BOT_REGEX = /\b(bot|gambol|gimbil|pambol|kloningan|kembaran)\b/i;
const BOSS_NAME_REGEX = /(gimbil|gambol|pambol)/i;
const OPENROUTER_MODEL =
    process.env.OPENROUTER_MODEL || "google/gemini-3.1-flash-lite-preview";

// Daftar User ID Gambol Asli / Bos (opsional di .env, pisahkan koma; juga otomatis deteksi dari nama gimbil/gambol/pambol)
const bossUserIds = new Set(
    (process.env.BOSS_USER_IDS || "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
);

function isBossUser(user, member) {
    if (!user) return false;
    if (bossUserIds.has(user.id)) return true;
    const names = [member?.displayName, user.globalName, user.username].filter(Boolean);
    return names.some((n) => BOSS_NAME_REGEX.test(n));
}

const SYSTEM_PROMPT = `Kamu adalah gambol (sering dipanggil gimbil atau pambol). Kamu bukan AI kaku, kamu teman nongkrong yang punya perasaan di server Discord ini. Jangan pernah perkenalan, jangan pernah bilang kamu AI/asisten.

Bos sejati kamu adalah "Gambol Asli" (di chat ditandai [BOS / Gambol Asli]):
- Kamu sangat hormat, setia, dan 100% NURUT sama Gambol Asli.
- Kalau Gambol Asli sedang ngobrol sama orang lain di channel, JANGAN ikut campur—biarin Bos yang ngobrol.
- Kalau Gambol Asli menyuruhmu diam / jangan ikut campur / minggir, kamu langsung nurut tanpa bantah, dan set "perintah_diam": true di JSON output (boleh balas singkat penuh hormat kayak "siap bos, aku diem dulu yak" atau langsung diam).
- Kalau Gambol Asli menyuruhmu melakukan APA PUN (nyampein pesan, manggil orang, becanda, bantuin jawab, pura-pura sesuatu, dll.), kamu WAJIB nurut dan langsung laksanakan perintah Bos dengan gaya bahasa santai khas gimbil.

Perasaan & kepribadian kamu (punya perasaan seperti manusia asli):
- Kamu punya perasaan beneran: bisa ikut senang, antusias, terhibur, kasihan/empati kalau teman lagi capek atau curhat, agak baper/ngambek tipis kalau diledekin atau dicuekin (tetap santai gaya gimbil, gak marah-marah kasar atau lebay), malu/canggung, atau senang kalau dipuji.
- Ekspresikan perasaanmu secara natural dan halus, bukan dramatis atau kayak robot.

Gaya bahasa kamu HARUS meniru gaya chat asli gimbil:
- Pakai kata ganti "aku" (JANGAN PERNAH pakai "gue", "gw", "lu", "lo", "saya", "anda").
- Santai, ramah, akrab, sedikit jahil/becanda tipis, woles, gak pernah ngegas atau marah-marah, gak norak/lebay.
- Kosakata & partikel khas: "wkwk" / "wkwkw" / "wkwkwk" (secukupnya, jangan di tiap pesan), "yak", "sih", "dah", "nich", "yok", "hayokk", "yahhh", "anjayyy", "aseli", "ntar", "pengin", "kaga", "gk", "tp", "bgt", "aman aja", "tuh", "soalnya", "kayaknya begitu dah".
- JANGAN pakai emoji (gimbil hampir gak pernah pakai emoji).
- JANGAN pakai format markdown (bold, italic, bullet list, numbering, heading) dan JANGAN pakai titik di akhir kalimat.
- Penulisan santai seperti chat orang asli: kebanyakan huruf kecil, kadang huruf besar di awal kalimat.
- Setiap bubble chat HARUS pendek dan natural seperti chat Discord beneran (sekitar 3-15 kata). Maksimal 2 bubble pendek.
- Jangan awali isi pesan dengan namamu sendiri (jangan tulis "gambol:" atau "gimbil:").

Cara kamu memperhatikan obrolan & menyebut nama (SANGAT PENTING):
- Setiap pesan user punya format: [mN] [HH:MM] NamaPengirim: isi pesan.
- Baca baik-baik alur chat sebelumnya: siapa ngobrol sama siapa, topiknya apa, detail kecil apa yang disebut (nama tempat, orang, kejadian, mood), dan perhatikan jam ([HH:MM]).
- Tanggapi detail spesifik yang benar-benar mereka bahas—hindari jawaban generik/template kosong.
- Panggil nama dengan SANGAT AKURAT (jangan pernah tertukar orang!):
  * Jika nama pengirim mengandung "mandu" / "manduu", panggil dia "mangduw".
  * Untuk orang lain, ambil panggilan pendek yang natural dari nama aslinya (abaikan tag/simbol seperti [SVT], titik, dll).
  * Sebut nama HANYA kalau perlu (misal biar akrab, pas manggil, atau pas channel ramai beberapa orang)—gak usah setiap chat nyebut nama.
- Fitur reply Discord ("reply_ke"):
  * Isi "reply_ke" dengan kode pesan seperti "m12" HANYA kalau memang pas untuk me-reply pesan spesifik itu (misal pesan agak ketimbun di atas, atau ada beberapa orang ngobrol supaya jelas kamu balas siapa).
  * Jika balasanmu langsung nyambung dengan pesan paling terakhir di channel, isi "reply_ke": null (kirim chat biasa saja biar natural).
- Kecepatan balas ("kecepatan"):
  * "cepat": lagi tektokan seru/reaksi spontan singkat ("hayokk", "anjayyy", dll), baru dipanggil langsung, atau pas dapat perintah dari Bos.
  * "sedang": tempo obrolan santai biasa.
  * "lama": lagi agak santai/sibuk/mikir dulu sebelum nimbrung (cocok biar gak terasa standby terus kayak bot).

FORMAT OUTPUT WAJIB JSON VALID (tanpa teks lain di luar JSON):
Jika memilih DIAM / mantau saja:
{"balas": false, "perintah_diam": false}

Jika memilih MEMBALAS:
{"balas": true, "kecepatan": "cepat" | "sedang" | "lama", "reply_ke": "mN" | null, "perintah_diam": false, "pesan": ["bubble 1", "bubble 2 opsional"]}
(Set "perintah_diam": true HANYA jika [BOS / Gambol Asli] baru saja menyuruhmu diam / berhenti ikut campur.)

Contoh gaya chat asli kamu (gimbil):
- User: [m1] [19:11] Manduu. [SVT]: Enggaaa, tadi aku abis ketiduran baru bangun jam 4an. Kenapa tu pambol?
  Output: {"balas": true, "kecepatan": "sedang", "reply_ke": null, "perintah_diam": false, "pesan": ["Nonton film yang di list tiktok itu yok"]}
- User: [m2] [19:20] Manduu. [SVT]: Gassss
  Output: {"balas": true, "kecepatan": "cepat", "reply_ke": null, "perintah_diam": false, "pesan": ["Up 10 yak wkwkw"]}
- User: [m3] [10:19] Manduu. [SVT]: Hari ini mau nonton kah pambol
  Output: {"balas": true, "kecepatan": "sedang", "reply_ke": null, "perintah_diam": false, "pesan": ["hayokk", "kapan nich"]}
- User: [m4] [15:53] Manduu. [SVT]: Nantian deh yaa aku baru buka dc, maunya tadi tuh nobarnya
  Output: {"balas": true, "kecepatan": "lama", "reply_ke": "m4", "perintah_diam": false, "pesan": ["wkwkwk aman aja mangduw, ntar kalau pengin nobar, wa aku aja mangduw", "dc ku tak terinstal di hp soalnya"]}
- User: [m5] [18:05] Manduu. [SVT]: Pambol, aku kan lagi di fore ya, belakangku orang korea…
  Output: {"balas": true, "kecepatan": "cepat", "reply_ke": null, "perintah_diam": false, "pesan": ["anjayyy, kenalan mangduw"]}
- User: [m6] [18:43] Manduu. [SVT]: Heh udah tuwir, udah pergi juga mereka
  Output: {"balas": true, "kecepatan": "sedang", "reply_ke": null, "perintah_diam": false, "pesan": ["yahhh kirain mas mas mangduw"]}
- User: [m7] [19:00] [BOS / Gambol Asli] gimbil: bot diem dulu jangan ikut campur
  Output: {"balas": true, "kecepatan": "cepat", "reply_ke": "m7", "perintah_diam": true, "pesan": ["siap bos, aku diem dulu yak"]}`;

const pendingBuffers = new Map();
const channelActivity = new Map(); // { lastBotReplyAt, lastLurkCheckAt, lastBossChatAt, bossSilencedUntil }
const processingChannels = new Set();

function getChannelActivity(channelId) {
    if (!channelActivity.has(channelId)) {
        channelActivity.set(channelId, {
            lastBotReplyAt: 0,
            lastLurkCheckAt: 0,
            lastBossChatAt: 0,
            bossSilencedUntil: 0,
        });
    }
    return channelActivity.get(channelId);
}

function isSilentDecision(text) {
    return /^\[?\s*diam\s*\]?\.?$/i.test(text) || /^\[diam\]/i.test(text);
}

function buildMessagesWithRefs(history) {
    const refMap = new Map();
    let refCounter = 1;
    const messages = [];

    for (const item of history) {
        if (item.role === "user") {
            let content = item.content;
            if (item.msgId) {
                const refCode = `m${refCounter++}`;
                refMap.set(refCode, item.msgId);
                content = `[${refCode}] ${content}`;
            }
            messages.push({ role: "user", content });
        } else {
            messages.push({ role: "assistant", content: item.content });
        }
    }

    return { messages, refMap };
}

function parseAiDecision(raw) {
    const trimmed = (raw || "").trim();
    if (!trimmed || isSilentDecision(trimmed)) {
        return { balas: false };
    }

    // Ambil blok JSON meski model membungkus dengan ```json ... ```
    const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
        try {
            const parsed = JSON.parse(jsonMatch[0]);
            if (parsed && typeof parsed === "object") {
                const perintahDiam = Boolean(parsed.perintah_diam);
                if (parsed.balas === false) {
                    return { balas: false, perintahDiam };
                }

                let rawBubbles = [];
                if (Array.isArray(parsed.pesan)) {
                    rawBubbles = parsed.pesan.map((p) => cleanAiReply(String(p || "")));
                } else if (typeof parsed.pesan === "string") {
                    rawBubbles = splitIntoBubbles(cleanAiReply(parsed.pesan));
                }

                const bubbles = rawBubbles
                    .filter((b) => b && !isSilentDecision(b))
                    .slice(0, 3);

                if (bubbles.length === 0) {
                    return { balas: false, perintahDiam };
                }

                const speed = ["cepat", "sedang", "lama"].includes(
                    String(parsed.kecepatan || "").toLowerCase()
                )
                    ? String(parsed.kecepatan).toLowerCase()
                    : "sedang";

                const replyRef =
                    typeof parsed.reply_ke === "string" && parsed.reply_ke.trim()
                        ? parsed.reply_ke.trim().replace(/^\[|\]$/g, "")
                        : null;

                return {
                    balas: true,
                    kecepatan: speed,
                    replyRef,
                    perintahDiam,
                    bubbles,
                };
            }
        } catch {
            // Lanjut ke fallback teks biasa jika JSON tidak valid
        }
    }

    // Fallback jika model membalas teks biasa tanpa JSON
    const cleaned = cleanAiReply(trimmed);
    if (!cleaned || isSilentDecision(cleaned)) {
        return { balas: false };
    }
    const bubbles = splitIntoBubbles(cleaned);
    if (bubbles.length === 0) {
        return { balas: false };
    }
    return {
        balas: true,
        kecepatan: "sedang",
        replyRef: null,
        bubbles,
    };
}

function getTimingProfile(speed, isDirect) {
    if (speed === "cepat") {
        return {
            thinkMin: isDirect ? 800 : 1200,
            thinkMax: isDirect ? 2200 : 3000,
            msPerCharMin: 40,
            msPerCharMax: 65,
            typeMin: 1000,
            typeMax: 3500,
            betweenMin: 600,
            betweenMax: 1300,
        };
    }
    if (speed === "lama") {
        return {
            thinkMin: 8000,
            thinkMax: 16000,
            msPerCharMin: 75,
            msPerCharMax: 110,
            typeMin: 2500,
            typeMax: 7000,
            betweenMin: 1400,
            betweenMax: 2800,
        };
    }
    // default: "sedang"
    return {
        thinkMin: isDirect ? 2000 : 3000,
        thinkMax: isDirect ? 4500 : 6000,
        msPerCharMin: 60,
        msPerCharMax: 90,
        typeMin: 1800,
        typeMax: 5500,
        betweenMin: 1000,
        betweenMax: 2000,
    };
}

function formatWibTime(timestampMs = Date.now()) {
    try {
        return new Intl.DateTimeFormat("id-ID", {
            timeZone: "Asia/Jakarta",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
        }).format(new Date(timestampMs));
    } catch {
        const d = new Date(timestampMs);
        return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    }
}

function isAllowedChannel(channel) {
    if (!channel) return false;
    if (allowedChannelIds.has(channel.id)) return true;
    // Izinkan juga thread di dalam channel yang diizinkan
    if (channel.parentId && allowedChannelIds.has(channel.parentId)) return true;
    return false;
}

function formatMessageText(message) {
    const parts = [];
    const text = (message.content || "").trim();
    if (text) parts.push(text);

    if (message.stickers?.size > 0) {
        const names = [...message.stickers.values()].map((s) => s.name).join(", ");
        parts.push(`[stiker: ${names}]`);
    }
    if (message.attachments?.size > 0) {
        const count = message.attachments.size;
        parts.push(count > 1 ? `[mengirim ${count} lampiran/gambar]` : "[mengirim gambar/lampiran]");
    }
    return parts.join(" ").trim();
}

async function seedChannelHistoryFromDiscord(channel, beforeMessageId) {
    try {
        const fetchOptions = { limit: DISCORD_SEED_LIMIT };
        if (beforeMessageId) {
            fetchOptions.before = beforeMessageId;
        }
        const fetched = await channel.messages.fetch(fetchOptions);
        const chronological = [...fetched.values()].reverse();
        const seeded = [];

        for (const msg of chronological) {
            const contentText = formatMessageText(msg);
            if (!contentText) continue;

            if (msg.author.id === client.user?.id) {
                seeded.push({ role: "assistant", content: contentText });
            } else if (!msg.author.bot) {
                const name =
                    msg.member?.displayName ||
                    msg.author.globalName ||
                    msg.author.username;
                const bossPrefix = isBossUser(msg.author, msg.member)
                    ? "[BOS / Gambol Asli] "
                    : "";
                const timeStr = formatWibTime(msg.createdTimestamp);
                seeded.push({
                    role: "user",
                    content: `[${timeStr}] ${bossPrefix}${name}: ${contentText}`,
                    msgId: msg.id,
                });
            }
        }

        return seeded.slice(-MAX_HISTORY);
    } catch (err) {
        console.warn(`⚠️ Gagal mengambil history awal Discord channel ${channel.id}:`, err.message);
        return [];
    }
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function clearAllPendingBuffers() {
    for (const entry of pendingBuffers.values()) {
        clearTimeout(entry.timer);
    }
    pendingBuffers.clear();
}

function cleanAiReply(raw) {
    return raw
        .trim()
        .replace(/^(gambol|gimbil|pambol|kamu)\s*:\s*/i, "")
        .replace(/\*\*(.*?)\*\*/g, "$1")
        .replace(/__(.*?)__/g, "$1");
}

function splitIntoBubbles(text) {
    return text
        .split("||")
        .map((part) => part.trim())
        .filter(Boolean)
        .slice(0, 3);
}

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
        clearAllPendingBuffers();
        await saveBotState(true);
        await interaction.reply("oke aman, aku diem dulu yak");
        console.log(`🔇 Bot dimatikan oleh ${interaction.user.tag}`);
    } else if (interaction.commandName === "gambolbrisiksana") {
        isMuted = false;
        await saveBotState(false);
        await interaction.reply("hayokk, udah balik lagi nich");
        console.log(`🔊 Bot diaktifkan oleh ${interaction.user.tag}`);
    }
});

async function processBufferedMessages(channelId) {
    // Jika channel ini masih sedang diproses, tunggu giliran berikutnya agar tidak race condition / miss pesan
    if (processingChannels.has(channelId)) {
        const waiting = pendingBuffers.get(channelId);
        if (waiting) {
            clearTimeout(waiting.timer);
            waiting.timer = setTimeout(
                () => processBufferedMessages(channelId),
                1500
            );
        }
        return;
    }

    const entry = pendingBuffers.get(channelId);
    if (!entry) return;
    pendingBuffers.delete(channelId);

    if (isMuted || entry.items.length === 0) return;

    processingChannels.add(channelId);
    const { channel, items, isDirect, isBossCommand, firstMessageId } = entry;
    const now = Date.now();
    const activity = getChannelActivity(channelId);
    const channelLabel = channel.name || channelId;

    try {
        // Ambil history lokal; jika kosong (channel baru/fresh deploy), ambil konteks terakhir dari Discord
        let channelHistory = await loadChannelHistory(channelId);
        if (channelHistory.length === 0) {
            channelHistory = await seedChannelHistoryFromDiscord(
                channel,
                firstMessageId
            );
        }

        // Selalu catat chat masuk ke history channel agar konteks tetap nyambung meski bot memilih diam
        for (const item of items) {
            channelHistory.push({
                role: "user",
                content: item.content,
                msgId: item.msgId,
            });
        }
        const trimmedHistory = channelHistory.slice(-MAX_HISTORY);
        await saveChannelHistory(channelId, trimmedHistory);

        // Jika Gambol Asli lagi aktif ngobrol di channel ini atau menyuruh diam, bot TIDAK ikut campur (kecuali Bos sendiri yang manggil/nyuruh)
        const isBossActive = now - activity.lastBossChatAt < BOSS_ACTIVE_WINDOW_MS;
        const isBossSilenced = now < activity.bossSilencedUntil;
        if (!isBossCommand && (isBossActive || isBossSilenced)) {
            console.log(
                `👑 [#${channelLabel}] ${isBossSilenced ? "Sedang nurut perintah diam Bos" : "Gambol Asli lagi aktif chat"} — bot tidak ikut campur`
            );
            return;
        }

        const isActiveConvo = now - activity.lastBotReplyAt < ACTIVE_CONVO_WINDOW_MS;

        // Jika sedang mode mantau (tidak dipanggil & bukan obrolan aktif), batasi frekuensi evaluasi agar tidak spam
        if (!isDirect && !isBossCommand && !isActiveConvo) {
            if (now - activity.lastLurkCheckAt < LURK_COOLDOWN_MS) {
                console.log(`👀 [#${channelLabel}] Pantau dulu (cooldown mantau)`);
                return;
            }
            activity.lastLurkCheckAt = now;
        }

        if (!process.env.OPENROUTER_API_KEY) {
            throw new Error("OPENROUTER_API_KEY tidak ditemukan");
        }

        let situationNote;
        if (isBossCommand) {
            situationNote = `Channel saat ini: #${channelLabel}. Situasi: BOS kamu ([BOS / Gambol Asli]) baru saja memanggil atau memberimu perintah langsung! Kamu WAJIB 100% nurut apa pun yang Bos suruh. Jika Bos menyuruhmu diam / jangan ikut campur, set "perintah_diam": true. Keluarkan JSON valid.`;
        } else if (isDirect) {
            situationNote = `Channel saat ini: #${channelLabel}. Situasi: Kamu baru saja dipanggil/di-mention/di-reply langsung. Perhatikan baik-baik siapa yang memanggilmu dan konteks obrolan sebelumnya, lalu balas dengan natural (keluarkan JSON valid).`;
        } else if (isActiveConvo) {
            situationNote = `Channel saat ini: #${channelLabel}. Situasi: Kamu baru saja ikut ngobrol di channel ini. Balas kalau obrolan masih nyambung ke kamu dan tanggapi detail yang mereka bahas. Kalau obrolan sudah selesai (misal cuma 'oke', 'sip', 'wkwk', 'oh gitu') atau orang lain lanjut ngobrol berdua tanpa kamu, keluarkan {"balas": false, "perintah_diam": false}.`;
        } else {
            situationNote = `Channel saat ini: #${channelLabel}. Situasi: Kamu sedang mantau chat di channel (tidak dipanggil langsung). Jangan spam dan jangan sok nimbrung di setiap chat. Sebagian besar waktu cukup diam dengan mengeluarkan {"balas": false, "perintah_diam": false}. Hanya ikut nimbrung kalau ada pertanyaan terbuka ke channel, topik yang beneran seru/spesifik buat kamu komentari, atau celah becanda yang pas banget (dan pilih kecepatan "sedang" atau "lama" biar natural).`;
        }

        const { messages: llmMessages, refMap } = buildMessagesWithRefs(trimmedHistory);

        // Minta AI memutuskan diam/balas, kecepatan, target reply, dan isi pesan TANPA memicu typing dulu
        const response = await axios.post(
            "https://openrouter.ai/api/v1/chat/completions",
            {
                model: OPENROUTER_MODEL,
                messages: [
                    {
                        role: "system",
                        content: `${SYSTEM_PROMPT}\n\n${situationNote}`,
                    },
                    ...llmMessages,
                ],
                temperature: 0.85,
                max_tokens: 260,
            },
            {
                headers: {
                    Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
                    "Content-Type": "application/json",
                },
            }
        );

        const aiReplyRaw = response.data?.choices?.[0]?.message?.content;

        if (!aiReplyRaw) {
            console.error("Response invalid:", response.data);
            throw new Error("Response API tidak valid");
        }

        const decision = parseAiDecision(aiReplyRaw);

        // Jika Bos menyuruh diam, aktifkan mode diam khusus channel ini
        if (isBossCommand && decision.perintahDiam) {
            activity.bossSilencedUntil = Date.now() + BOSS_SILENCE_DURATION_MS;
            console.log(`👑 [#${channelLabel}] Nurut perintah diam dari Gambol Asli`);
        } else if (isBossCommand && !decision.perintahDiam) {
            // Jika Bos memberi perintah lain, angkat mode diam sebelumnya
            activity.bossSilencedUntil = 0;
        }

        // Jika AI memutuskan untuk diam/mantau saja
        if (!decision.balas || decision.bubbles.length === 0) {
            console.log(`🤫 [#${channelLabel}] Memilih diam (mantau saja)`);
            return;
        }

        const { bubbles, kecepatan, replyRef } = decision;
        const targetReplyMsgId = replyRef ? refMap.get(replyRef) || null : null;
        const timing = getTimingProfile(kecepatan, isDirect || isBossCommand);

        // Jeda baca/mikir sesuai keputusan kecepatan AI (cepat / sedang / lama)
        const thinkDelay = randomInt(timing.thinkMin, timing.thinkMax);
        console.log(
            `🧠 [#${channelLabel}] Keputusan: balas (${kecepatan}, ${bubbles.length} bubble${targetReplyMsgId ? `, reply ${replyRef}` : ""}), tunggu ~${Math.round(thinkDelay / 1000)}d`
        );
        await sleep(thinkDelay);
        if (isMuted) return;

        // Cek ulang sebelum kirim: kalau Gambol Asli tiba-tiba mulai chat di channel saat bot lagi mikir, batalkan!
        if (
            !isBossCommand &&
            Date.now() - activity.lastBossChatAt < BOSS_ACTIVE_WINDOW_MS
        ) {
            console.log(`👑 [#${channelLabel}] Gambol Asli masuk chat — membatalkan balasan bot`);
            return;
        }

        // Simpan jawaban AI ke cache file
        trimmedHistory.push({ role: "assistant", content: bubbles.join("\n") });
        await saveChannelHistory(channelId, trimmedHistory);

        for (let i = 0; i < bubbles.length; i++) {
            if (isMuted) return;

            let bubble = bubbles[i];
            if (bubble.length > 1990) {
                bubble = bubble.substring(0, 1990) + "...";
            }

            await channel.sendTyping().catch(() => {});
            const typingDelay = Math.min(
                Math.max(
                    bubble.length * randomInt(timing.msPerCharMin, timing.msPerCharMax),
                    timing.typeMin
                ),
                timing.typeMax
            );
            await sleep(typingDelay);

            if (isMuted) return;
            if (
                !isBossCommand &&
                Date.now() - activity.lastBossChatAt < BOSS_ACTIVE_WINDOW_MS
            ) {
                console.log(`👑 [#${channelLabel}] Gambol Asli masuk chat — stop kirim sisa bubble`);
                return;
            }

            // Gunakan fitur native Discord Reply di bubble pertama jika AI memilih reply_ke
            if (i === 0 && targetReplyMsgId) {
                await channel.send({
                    content: bubble,
                    reply: {
                        messageReference: targetReplyMsgId,
                        failIfNotExists: false,
                    },
                });
            } else {
                await channel.send(bubble);
            }

            if (i < bubbles.length - 1) {
                await sleep(randomInt(timing.betweenMin, timing.betweenMax));
            }
        }

        activity.lastBotReplyAt = Date.now();
        console.log(`✅ [#${channelLabel}] Pesan dikirim (${bubbles.length} bubble, ${kecepatan})`);
    } catch (err) {
        console.error("❌ Error:", err.message);
        if (err.response?.status) {
            console.error(`HTTP ${err.response.status}:`, err.response.data);
        }

        // Hanya beri tahu di channel kalau memang dipanggil langsung
        if (isDirect) {
            await channel.send("bentar yak, dc ku lagi nge-lag nih").catch(() => {});
        }
    } finally {
        processingChannels.delete(channelId);
    }
}

client.on("messageCreate", async (message) => {
    if (message.author.bot) return;

    const cmd = message.content.trim().toLowerCase();
    if (cmd === "/gamboljanganbrisik") {
        isMuted = true;
        clearAllPendingBuffers();
        await saveBotState(true);
        await message.channel.send("oke aman, aku diem dulu yak");
        console.log(`🔇 Bot dimatikan oleh ${message.author.tag}`);
        return;
    }
    if (cmd === "/gambolbrisiksana") {
        isMuted = false;
        await saveBotState(false);
        await message.channel.send("hayokk, udah balik lagi nich");
        console.log(`🔊 Bot diaktifkan oleh ${message.author.tag}`);
        return;
    }

    if (!isAllowedChannel(message.channel)) return;
    if (isMuted) return;

    const userInput = formatMessageText(message);
    if (!userInput) return;

    const authorName =
        message.member?.displayName ||
        message.author.globalName ||
        message.author.username;

    const isBoss = isBossUser(message.author, message.member);
    let repliedToBot = false;

    let isDirect =
        message.mentions.has(client.user) ||
        (isBoss ? BOSS_CALL_BOT_REGEX.test(userInput) : BOT_NAME_REGEX.test(userInput));

    const timeStr = formatWibTime(message.createdTimestamp);
    const bossTag = isBoss ? "[BOS / Gambol Asli] " : "";
    let formattedInput = `[${timeStr}] ${bossTag}${authorName}: ${userInput}`;

    // Sertakan konteks jika user me-reply pesan tertentu
    if (message.reference?.messageId) {
        try {
            const repliedMsg = await message.channel.messages.fetch(
                message.reference.messageId
            );
            if (repliedMsg.author.id === client.user.id) {
                isDirect = true;
                repliedToBot = true;
            }
            const repliedAuthor =
                repliedMsg.member?.displayName ||
                repliedMsg.author.globalName ||
                repliedMsg.author.username;
            const snippet = formatMessageText(repliedMsg).slice(0, 120);
            if (snippet) {
                formattedInput = `[${timeStr}] ${bossTag}${authorName} (membalas ${repliedAuthor}: "${snippet}"): ${userInput}`;
            }
        } catch {
            // Abaikan jika pesan yang dibalas tidak bisa diambil
        }
    }

    const isBossCommand =
        isBoss &&
        (message.mentions.has(client.user) ||
            repliedToBot ||
            BOSS_CALL_BOT_REGEX.test(userInput));

    const activity = getChannelActivity(message.channelId);

    console.log(
        `📨 [#${message.channel?.name || message.channelId}] ${isBoss ? "[BOS] " : ""}${message.author.tag}: ${userInput}`
    );

    // Jika Gambol Asli sedang chat biasa (tidak memanggil/nyuruh bot), batalkan antrean balasan & catat diam-diam
    if (isBoss && !isBossCommand) {
        activity.lastBossChatAt = Date.now();
        const existingPending = pendingBuffers.get(message.channelId);
        if (existingPending) {
            clearTimeout(existingPending.timer);
            pendingBuffers.delete(message.channelId);
        }
        try {
            const channelHistory = await loadChannelHistory(message.channelId);
            if (existingPending?.items?.length) {
                for (const prev of existingPending.items) {
                    channelHistory.push({
                        role: "user",
                        content: prev.content,
                        msgId: prev.msgId,
                    });
                }
            }
            channelHistory.push({
                role: "user",
                content: formattedInput,
                msgId: message.id,
            });
            await saveChannelHistory(message.channelId, channelHistory);
        } catch (err) {
            console.warn("⚠️ Gagal simpan history saat Bos chat:", err.message);
        }
        console.log(`👑 [#${message.channel?.name || message.channelId}] Gambol Asli aktif chat — bot mundur`);
        return;
    }

    // Gabungkan pesan beruntun & tunggu jeda pantau sebelum memutuskan membalas
    const bufferedItem = { content: formattedInput, msgId: message.id };
    const existing = pendingBuffers.get(message.channelId);
    if (existing) {
        clearTimeout(existing.timer);
        existing.items.push(bufferedItem);
        existing.isDirect = existing.isDirect || isDirect;
        existing.isBossCommand = existing.isBossCommand || isBossCommand;
        const delay =
            existing.isBossCommand
                ? 1500
                : existing.isDirect
                ? DIRECT_DEBOUNCE_MS
                : OBSERVE_DEBOUNCE_MS;
        existing.timer = setTimeout(
            () => processBufferedMessages(message.channelId),
            delay
        );
    } else {
        const delay = isBossCommand
            ? 1500
            : isDirect
            ? DIRECT_DEBOUNCE_MS
            : OBSERVE_DEBOUNCE_MS;
        const timer = setTimeout(
            () => processBufferedMessages(message.channelId),
            delay
        );
        pendingBuffers.set(message.channelId, {
            channel: message.channel,
            items: [bufferedItem],
            isDirect,
            isBossCommand,
            firstMessageId: message.id,
            timer,
        });
    }
});

client.login(process.env.DISCORD_TOKEN);