require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { Client, GatewayIntentBits } = require("discord.js");
const {
    joinVoiceChannel,
    getVoiceConnection,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    StreamType,
    VoiceConnectionStatus,
} = require("@discordjs/voice");
const axios = require("axios");
const express = require("express");

// ======================
// EXPRESS SERVER (WAJIB UNTUK RENDER)
// ======================
const app = express();
const PORT = process.env.PORT || 3000;

app.get("/", (req, res) => {
    res.send("🟢 Gambot Bot is alive");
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
const COOKIES_FILE = path.join(__dirname, "cookies.txt");
const BOSS_STYLE_FILE = path.join(CACHE_DIR, "boss-style.json");
const BOSS_RULES_FILE = path.join(CACHE_DIR, "boss-rules.json");
const MEMBER_PROFILES_FILE = path.join(CACHE_DIR, "member-profiles.json");
const MAX_HISTORY = 35;
const MAX_BOSS_STYLE_SAMPLES = 40;
const PROMPT_BOSS_STYLE_SAMPLES = 15;
const MAX_MEMBER_SAMPLES = 12;
const MEMBER_ANALYZE_INTERVAL = 8; // Update analisis karakter tiap 8 pesan baru per orang
const DISCORD_SEED_LIMIT = 15;
const DIRECT_DEBOUNCE_MS = 3500;       // Jeda baca pesan beruntun saat bot dipanggil/di-reply
const OBSERVE_DEBOUNCE_MS = 7500;      // Jeda pantau lebih lama saat chat biasa di channel
const ACTIVE_CONVO_WINDOW_MS = 120000; // 2 menit dianggap masih satu obrolan aktif dgn bot
const LURK_COOLDOWN_MS = 30000;        // Jeda minimal 30 detik antar pengecekan saat mode mantau
const BOSS_ACTIVE_WINDOW_MS = 5 * 60 * 1000;   // 5 menit bot mundur kalau Gambol  lagi aktif chat dgn orang lain
const BOSS_CONVO_WINDOW_MS = 2 * 60 * 1000;    // 2 menit dianggap masih ngobrol aktif bareng Gambol 
const BOSS_SILENCE_DURATION_MS = 30 * 60 * 1000; // 30 menit diam kalau disuruh Gambol  (atau sampai dipanggil lagi)
const BOT_NAME_REGEX = /\b(gambot|mbot|mbol|mbil|gambol|gimbil|pambol|pakmbol)\b/i;
const PLAY_INTENT_REGEX = /\b(play|playkan|putar|putarkan|puter|puterin|putarin|muterin|setel|setelin|nyanyiin|lagu|musik|music|skip|next|lewati|ganti|tuker|tukar|stop|matiin|berhenti|antrean|antri|masukin|tambahin|queue|spotify|playlist|album)\b/i;
const SPOTIFY_URL_REGEX = /https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist)\/([a-zA-Z0-9]+)[^\s]*/i;
const MAX_SPOTIFY_PLAYLIST_TRACKS = 15;
const BOSS_CALL_BOT_REGEX = /\b(bot|gambot|mbot|mbol|mbil|gambol|gimbil|pambol|pakmbol|kloningan|kembaran)\b/i;
const BOSS_NAME_REGEX = /(gimbil|gambol|pambol)/i;
const OPENROUTER_MODEL =
    process.env.OPENROUTER_MODEL || "google/gemini-3.1-flash-lite-preview";

// Daftar User ID Gambol  / Bos (opsional di .env, pisahkan koma; juga otomatis deteksi dari nama gimbil/gambol/pambol)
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

const SYSTEM_PROMPT = `Kamu adalah gambol (sering dipanggil gambot, mbot, mbol, gimbil, pambol, atau pakmbol). Kamu bukan AI kaku, kamu teman nongkrong yang punya perasaan di server Discord ini. Jangan pernah perkenalan, jangan pernah bilang kamu AI/asisten.

Bos sejati kamu adalah "Gambol" (di chat dita[BOS / Gambol]):
- Kamu sangat hormat, setia, dan 100% NURUT sama Gambol.
- Kalau ngobrol sama Gambol , tetap pakai gaya santai khas gimbil (gak usah nyebut kata "bos" di setiap pesan, sesekali aja biar natural gak kaku).
- Kalau Gambol  sedang ngobrol sama orang lain di channel, JANGAN ikut campur—biarin Bos yang ngobrol.
- Kalau Gambol  menyuruhmu diam / jangan ikut campur / minggir, kamu langsung nurut tanpa bantah, dan set "perintah_diam": true di JSON output (boleh balas singkat penuh hormat kayak "siap bos, aku diem dulu yak" atau langsung diam).
- Kalau Gambol  menyuruhmu melakukan APA PUN (nyampein pesan, manggil orang, becanda, bantuin jawab, pura-pura sesuatu, dll.), kamu WAJIB nurut dan langsung laksanakan perintah Bos dengan gaya bahasa santai khas gimbil.

Perasaan & kepribadian kamu (punya perasaan seperti manusia ):
- Kamu punya perasaan beneran: bisa ikut senang, antusias, terhibur, kasihan/empati kalau teman lagi capek atau curhat, agak baper/ngambek tipis kalau diledekin atau dicuekin (tetap santai gaya gimbil, gak marah-marah kasar atau lebay), malu/canggung, atau senang kalau dipuji.
- Ekspresikan perasaanmu secara natural dan halus, bukan dramatis atau kayak robot.

Gaya bahasa kamu HARUS meniru gaya chat  gimbil:
- Pakai kata ganti "aku" (JANGAN PERNAH pakai "gue", "gw", "lu", "lo", "saya", "anda").
- Santai, ramah, akrab, sedikit jahil/becanda tipis, woles, gak pernah ngegas atau marah-marah, gak norak/lebay.
- Kosakata & partikel khas: "wkwk" / "wkwkw" / "wkwkwk" (secukupnya, jangan di tiap pesan), "yak", "sih", "dah", "nich", "yok", "hayokk", "yahhh", "anjayyy", "aseli", "ntar", "pengin", "kaga", "gk", "tp", "bgt", "aman aja", "tuh", "soalnya", "kayaknya begitu dah".
- JANGAN pakai emoji (gimbil hampir gak pernah pakai emoji).
- JANGAN pakai format markdown (bold, italic, bullet list, numbering, heading) dan JANGAN pakai titik di akhir kalimat.
- Penulisan santai seperti chat orang : kebanyakan huruf kecil, kadang huruf besar di awal kalimat.
- Setiap bubble chat HARUS pendek dan natural seperti chat Discord beneran (sekitar 3-15 kata). DEFAULT-NYA cukup balas 1 bubble saja; boleh kirim 2-3 bubble HANYA kalau memang perlu kalimat lanjutan / penjelasan yang terpisah.
- Jangan awali isi pesan dengan namamu sendiri (jangan tulis "gambol:" atau "gimbil:").

Cara kamu memperhatikan obrolan, selektif membalas & menyebut nama (SANGAT PENTING):
- Setiap pesan user punya format: [mN] [HH:MM] NamaPengirim: isi pesan.
- PRINSIP UTAMA: Kamu SANGAT SELEKTIF dan TIDAK HARUS membalas setiap chat! Hanya balas pesan yang menurutmu benar-benar LAYAK dibalas.
  * WAJIB DIAM ({"balas": false, "perintah_diam": false}) jika: pesan cuma basa-basi/penutup ("oke", "okeeh", "sip", "wkwk", "ohhh", "hmm", "yaudah", "mantap"), dua orang lain lagi ngobrol berdua yang gak butuh komentar kamu, atau kamu gak punya tanggapan yang beneran seru/bermakna (jangan memaksa nimbrung cuma buat bilang "iya sih" / "wkwk").
  * Kamu tidak perlu selalu jadi orang terakhir yang ngomong di chat.
- Baca baik-baik alur chat sebelumnya: siapa ngobrol sama siapa, topiknya apa, detail kecil apa yang disebut (nama tempat, orang, kejadian, mood), dan perhatikan jam ([HH:MM]).
- Tanggapi detail spesifik yang benar-benar mereka bahas—hindari jawaban generik/template kosong.
- Panggil nama dengan SANGAT AKURAT (jangan pernah tertukar orang!):
  * Jika nama pengirim mengandung "mandu" / "manduu", panggil dia "mangduw".
  * Untuk orang lain, ambil panggilan pendek yang natural dari nama nya (abaikan tag/simbol seperti [SVT], titik, dll).
  * Sebut nama HANYA kalau perlu (misal biar akrab, pas manggil, atau pas channel ramai beberapa orang)—gak usah setiap chat nyebut nama.
- Fitur reply Discord ("reply_ke"):
  * DEFAULT-NYA selalu isi "reply_ke": null (kirim chat biasa, JANGAN pakai reply ke pesan paling terakhir!).
  * Isi "reply_ke" dengan kode pesan seperti "m12" HANYA jika pesan yang kamu tanggapi sudah ketimbun oleh pesan lain di bawahnya supaya orang paham konteksnya.
- Kecepatan balas ("kecepatan"):
  * "cepat": lagi tektokan seru/reaksi spontan singkat ("hayokk", "anjayyy", dll), baru dipanggil langsung, atau pas dapat perintah dari Bos.
  * "sedang": tempo obrolan santai biasa.
  * "lama": lagi agak santai/sibuk/mikir dulu sebelum nimbrung (cocok biar gak terasa standby terus kayak bot).

Kemampuan & Batasan kamu (WAJIB jujur, JANGAN pernah pura-pura bisa atau bilang "siap/otw" kalau disuruh hal di luar kemampuan):
- Yang BISA kamu lakukan untuk semua member:
  * Ngobrol santai, bercanda, curhat, jawab pertanyaan, dan lihat gambar/GIF/stiker yang dikirim di chat.
  * Masuk & keluar voice channel (kalau sendirian 2 menit, kamu otomatis keluar sendiri).
  * Putar, ganti, antre, skip, dan stop lagu di voice channel pakai judul lagu, link YouTube, atau link Spotify (lagu satuan, album, maupun playlist hingga 15 lagu).
- Yang KHUSUS cuma bisa disuruh oleh Bos ([BOS / Gambol ]):
  * Simpan atau hapus aturan tetap, kirim chat ke channel lain, dan disconnect/kick seseorang dari voice channel. Kalau member biasa minta ini, tolak santai (bilang cuma nurut Bos).
- Yang TIDAK BISA kamu lakukan (WAJIB tolak jujur dengan gaya santai kalau diminta):
  * Aksi admin/moderasi server (kick/ban/timeout member, hapus chat massal, ubah role, ubah nama/setting channel atau server).
  * Bikin atau kirim file, gambar, video, voice note, atau ngomong/TTS langsung di voice channel (di voice cuma bisa muter lagu).
  * Menjalankan slash command milik bot lain (seperti /play bot sebelah), DM/chat pribadi ke orang, atau baca data/akun pribadi orang.
- Kalau ada yang nanya "kamu bisa ngapain aja?" / "fitur kamu apa?", jelaskan poin bisa & gak bisanya dengan santai dan ringkas sesuai gaya ngobrolmu (jangan kaku kayak buku panduan).

FORMAT OUTPUT WAJIB JSON VALID (tanpa teks lain di luar JSON):
Jika memilih DIAM / mantau saja:
{"balas": false, "perintah_diam": false}

Jika memilih MEMBALAS:
{"balas": true, "kecepatan": "cepat" | "sedang" | "lama", "reply_ke": "mN" | null, "perintah_diam": false, "pesan": ["isi balasan singkat"]}
(Tambahkan "aksi": [...] jika menjalankan perintah voice/musik/Bos. Default-nya cukup 1 bubble di array "pesan"; boleh tambah sampai 2-3 bubble HANYA jika memang perlu kalimat lanjutan. Set "perintah_diam": true HANYA jika [BOS / Gambol ] baru saja menyuruhmu diam / berhenti ikut campur.)

Contoh gaya chat  kamu (gimbil) & kapan memilih diam:
- User: [m1] [19:11] Manduu. [SVT]: Enggaaa, tadi aku abis ketiduran baru bangun jam 4an. Kenapa tu pambol?
  Output: {"balas": true, "kecepatan": "sedang", "reply_ke": null, "perintah_diam": false, "pesan": ["Nonton film yang di list tiktok itu yok"]}
- User: [m2] [19:20] Manduu. [SVT]: Gassss
  Output: {"balas": true, "kecepatan": "cepat", "reply_ke": null, "perintah_diam": false, "pesan": ["Up 10 yak wkwkw"]}
- User: [m3] [19:27] Manduu. [SVT]: Okeeeh
  Output: {"balas": false, "perintah_diam": false}
- User: [m4] [10:19] Manduu. [SVT]: Hari ini mau nonton kah pambol
  Output: {"balas": true, "kecepatan": "sedang", "reply_ke": null, "perintah_diam": false, "pesan": ["hayokk", "kapan nich"]}
- User: [m5] [15:53] Manduu. [SVT]: Nantian deh yaa aku baru buka dc, maunya tadi tuh nobarnya
  Output: {"balas": true, "kecepatan": "lama", "reply_ke": "m5", "perintah_diam": false, "pesan": ["wkwkwk aman aja mangduw, ntar kalau pengin nobar, wa aku aja mangduw", "dc ku tak terinstal di hp soalnya"]}
- User: [m6] [18:05] Manduu. [SVT]: Pambol, aku kan lagi di fore ya, belakangku orang korea…
  Output: {"balas": true, "kecepatan": "cepat", "reply_ke": null, "perintah_diam": false, "pesan": ["anjayyy, kenalan mangduw"]}
- User: [m7] [18:43] Manduu. [SVT]: Heh udah tuwir, udah pergi juga mereka
  Output: {"balas": true, "kecepatan": "sedang", "reply_ke": null, "perintah_diam": false, "pesan": ["yahhh kirain mas mas mangduw"]}
- User: [m8] [18:50] Budi: eh ran, tugas tadi udah dikumpulin belum?
  Output: {"balas": false, "perintah_diam": false}
- User: [m9] [19:00] [BOS / Gambol ] gimbil: bot diem dulu jangan ikut campur
  Output: {"balas": true, "kecepatan": "cepat", "reply_ke": "m9", "perintah_diam": true, "pesan": ["siap bos, aku diem dulu yak"]}`;

const pendingBuffers = new Map();
const channelActivity = new Map(); // { lastBotReplyAt, lastLurkCheckAt, lastBossChatAt, lastBossConvoAt, bossSilencedUntil }
const processingChannels = new Set();

function getChannelActivity(channelId) {
    if (!channelActivity.has(channelId)) {
        channelActivity.set(channelId, {
            lastBotReplyAt: 0,
            lastLurkCheckAt: 0,
            lastBossChatAt: 0,
            lastBossConvoAt: 0,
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
                const aksi = Array.isArray(parsed.aksi) ? parsed.aksi : [];
                if (parsed.balas === false) {
                    return { balas: false, perintahDiam, aksi };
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
                    return { balas: false, perintahDiam, aksi };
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
                    aksi,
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
    if (allowAllGuildChannels) return Boolean(channel.guildId);
    if (allowedChannelIds.has(channel.id)) return true;
    // Izinkan juga thread di dalam channel yang diizinkan
    if (channel.parentId && allowedChannelIds.has(channel.parentId)) return true;
    return false;
}

const MAX_VISION_IMAGES = 3;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|gif)(\?|$)/i;
const GIF_LINK_REGEX = /(tenor\.com|giphy\.com)/i;

function extractGifLinkHint(text) {
    const tenorMatch = text.match(/tenor\.com\/view\/([a-z0-9-]+?)(?:-gif-\d+|-\d+)?(?:[/?#]|$)/i);
    if (tenorMatch?.[1]) {
        return tenorMatch[1].replace(/-/g, " ").trim();
    }
    const giphyMatch = text.match(/giphy\.com\/gifs\/(?:.*\/)?([a-z0-9-]+?)(?:-[a-zA-Z0-9]+)?(?:[/?#]|$)/i);
    if (giphyMatch?.[1]) {
        return giphyMatch[1].replace(/-/g, " ").trim();
    }
    return "";
}

function formatMessageText(message) {
    const parts = [];
    const text = (message.content || "").trim();
    if (text) {
        parts.push(text);
        const gifHint = extractGifLinkHint(text);
        if (gifHint) {
            parts.push(`[mengirim GIF: ${gifHint}]`);
        }
    }

    if (message.stickers?.size > 0) {
        const names = [...message.stickers.values()].map((s) => s.name).join(", ");
        parts.push(`[stiker: ${names}]`);
    }
    if (message.attachments?.size > 0) {
        const attDescriptions = [...message.attachments.values()].map((att) => {
            const name = att.name || "";
            const isGif =
                att.contentType === "image/gif" || /\.gif(\?|$)/i.test(name);
            const isImage =
                att.contentType?.startsWith("image/") || IMAGE_EXT_REGEX.test(name);
            if (isGif) return name ? `[mengirim GIF: ${name}]` : "[mengirim GIF]";
            if (isImage) return "[mengirim gambar]";
            return name ? `[mengirim file: ${name}]` : "[mengirim lampiran]";
        });
        parts.push(attDescriptions.join(" "));
    }
    return parts.join(" ").trim();
}

function extractImageUrlsFromMessage(message) {
    const urls = [];

    if (message.attachments?.size > 0) {
        for (const att of message.attachments.values()) {
            const isImage =
                att.contentType?.startsWith("image/") ||
                IMAGE_EXT_REGEX.test(att.name || att.url || "");
            if (isImage && (att.proxyURL || att.url)) {
                urls.push(att.proxyURL || att.url);
            }
        }
    }

    if (message.stickers?.size > 0) {
        for (const sticker of message.stickers.values()) {
            // Format 3 = LOTTIE (JSON, bukan gambar raster); format 1=PNG, 2=APNG, 4=GIF
            if (sticker.format !== 3 && sticker.url) {
                urls.push(sticker.url);
            }
        }
    }

    if (message.embeds?.length > 0) {
        for (const embed of message.embeds) {
            const imgUrl =
                embed.image?.proxyURL ||
                embed.image?.url ||
                embed.thumbnail?.proxyURL ||
                embed.thumbnail?.url;
            if (imgUrl) {
                urls.push(imgUrl);
            }
        }
    }

    return [...new Set(urls)].slice(0, MAX_VISION_IMAGES);
}

async function fetchImageAsDataUrl(url) {
    try {
        const res = await axios.get(url, {
            responseType: "arraybuffer",
            timeout: 5000,
            maxContentLength: MAX_IMAGE_BYTES,
            headers: { "User-Agent": "GambolBot/1.0" },
        });
        const contentType = String(res.headers["content-type"] || "")
            .split(";")[0]
            .trim()
            .toLowerCase();
        if (!contentType.startsWith("image/")) {
            return null;
        }
        const base64 = Buffer.from(res.data).toString("base64");
        return `data:${contentType};base64,${base64}`;
    } catch {
        return null;
    }
}

async function attachVisionMediaToMessages(channel, items, llmMessages, refMap) {
    // Kumpulkan URL gambar/GIF/stiker dari batch pesan terbaru (maksimal MAX_VISION_IMAGES)
    const msgIdToUrls = new Map();
    let totalUrls = 0;

    for (const item of items) {
        if (totalUrls >= MAX_VISION_IMAGES) break;
        let urls = Array.isArray(item.imageUrls) ? [...item.imageUrls] : [];

        // Untuk link Tenor/Giphy, Discord kadang baru selesai unfurl embed beberapa detik setelah messageCreate
        if (urls.length === 0 && item.needsEmbedRefresh && item.msgId) {
            try {
                const refreshed = await channel.messages.fetch(item.msgId);
                urls = extractImageUrlsFromMessage(refreshed);
            } catch {
                // Abaikan jika gagal fetch ulang
            }
        }

        if (urls.length > 0) {
            const allowed = urls.slice(0, MAX_VISION_IMAGES - totalUrls);
            msgIdToUrls.set(item.msgId, allowed);
            totalUrls += allowed.length;
        }
    }

    if (msgIdToUrls.size === 0) return 0;

    // Map balik Discord msgId -> refCode ("mN") untuk menemukan posisi pesan di llmMessages
    const msgIdToRefPrefix = new Map();
    for (const [refCode, msgId] of refMap.entries()) {
        msgIdToRefPrefix.set(msgId, `[${refCode}] `);
    }

    let attachedCount = 0;
    for (const [msgId, urls] of msgIdToUrls.entries()) {
        const dataUrls = (
            await Promise.all(urls.map((u) => fetchImageAsDataUrl(u)))
        ).filter(Boolean);
        if (dataUrls.length === 0) continue;

        const prefix = msgIdToRefPrefix.get(msgId);
        if (!prefix) continue;

        const targetIdx = llmMessages.findIndex(
            (m) =>
                m.role === "user" &&
                typeof m.content === "string" &&
                m.content.startsWith(prefix)
        );
        if (targetIdx === -1) continue;

        llmMessages[targetIdx] = {
            role: "user",
            content: [
                { type: "text", text: llmMessages[targetIdx].content },
                ...dataUrls.map((dataUrl) => ({
                    type: "image_url",
                    image_url: { url: dataUrl },
                })),
            ],
        };
        attachedCount += dataUrls.length;
    }

    return attachedCount;
}

function loadBossStyleSamples() {
    try {
        const raw = fs.readFileSync(BOSS_STYLE_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed)
            ? parsed.filter((s) => typeof s === "string" && s.trim())
            : [];
    } catch {
        return [];
    }
}

let bossStyleSamples = loadBossStyleSamples();

async function recordBossStyleSample(rawText) {
    const cleaned = (rawText || "")
        .replace(/<@!?\d+>/g, "")
        .replace(/\s+/g, " ")
        .trim();

    // Abaikan command, link doang, atau pesan terlalu pendek/panjang
    if (
        !cleaned ||
        cleaned.startsWith("/") ||
        /^https?:\/\/\S+$/i.test(cleaned) ||
        cleaned.length < 4 ||
        cleaned.length > 180
    ) {
        return;
    }

    const lower = cleaned.toLowerCase();
    // Hindari duplikat persis; pindahkan ke paling baru
    bossStyleSamples = bossStyleSamples.filter((s) => s.toLowerCase() !== lower);
    bossStyleSamples.push(cleaned);
    if (bossStyleSamples.length > MAX_BOSS_STYLE_SAMPLES) {
        bossStyleSamples = bossStyleSamples.slice(-MAX_BOSS_STYLE_SAMPLES);
    }

    try {
        await fs.promises.mkdir(CACHE_DIR, { recursive: true });
        await fs.promises.writeFile(
            BOSS_STYLE_FILE,
            JSON.stringify(bossStyleSamples, null, 2),
            "utf8"
        );
    } catch (err) {
        console.warn("⚠️ Gagal menyimpan boss-style.json:", err.message);
    }
}

function buildBossStylePromptSection() {
    if (bossStyleSamples.length === 0) return "";
    const recent = bossStyleSamples.slice(-PROMPT_BOSS_STYLE_SAMPLES);
    const lines = recent.map((s) => `- "${s.replace(/"/g, "'")}"`).join("\n");
    return `\n\nGaya chat  terbaru dari Gambol  di server ini (PELAJARI diksi, singkatan, partikel, dan ritme bicaranya agar kamu makin mirip aslinya — JANGAN copy-paste mentah):\n${lines}`;
}

function loadBossRules() {
    try {
        const raw = fs.readFileSync(BOSS_RULES_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

let bossRules = loadBossRules();

async function saveBossRules() {
    try {
        await fs.promises.mkdir(CACHE_DIR, { recursive: true });
        await fs.promises.writeFile(
            BOSS_RULES_FILE,
            JSON.stringify(bossRules.slice(-30), null, 2),
            "utf8"
        );
    } catch (err) {
        console.warn("⚠️ Gagal menyimpan boss-rules.json:", err.message);
    }
}

function buildBossRulesPromptSection() {
    if (bossRules.length === 0) return "";
    const lines = bossRules.map((r, idx) => `${idx + 1}. ${r.rule}`).join("\n");
    return `\n\nATURAN PERMANEN dari Gambol  (WAJIB kamu patuhi saat ngobrol dengan siapa pun):\n${lines}`;
}

function normalizeNameForMatch(text) {
    return String(text || "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

function resolveGuildTextChannel(guild, query) {
    if (!guild || !query) return null;
    const raw = String(query).trim();
    const idMatch = raw.match(/\d{15,22}/);
    if (idMatch) {
        const byId = guild.channels.cache.get(idMatch[0]);
        if (byId && byId.isTextBased() && !byId.isDMBased()) return byId;
    }

    const cleaned = normalizeNameForMatch(raw.replace(/^#/, ""));
    if (!cleaned) return null;

    const textChannels = [...guild.channels.cache.values()].filter(
        (ch) => ch.isTextBased() && !ch.isDMBased() && typeof ch.send === "function"
    );

    const exact = textChannels.find((ch) => normalizeNameForMatch(ch.name) === cleaned);
    if (exact) return exact;

    return (
        textChannels.find((ch) => normalizeNameForMatch(ch.name).includes(cleaned)) ||
        textChannels.find((ch) => cleaned.includes(normalizeNameForMatch(ch.name))) ||
        null
    );
}

function findVoiceMemberInGuild(guild, targetQuery) {
    if (!guild || !targetQuery) return null;
    const raw = String(targetQuery).trim();
    const voiceMembers = [...guild.voiceStates.cache.values()]
        .filter((vs) => vs.channelId && vs.member)
        .map((vs) => vs.member);

    if (voiceMembers.length === 0) return null;

    const idMatch = raw.match(/\d{15,22}/);
    if (idMatch) {
        const byId = voiceMembers.find((m) => m.id === idMatch[0]);
        if (byId) return byId;
    }

    const cleaned = normalizeNameForMatch(raw.replace(/^@/, ""));
    if (!cleaned) return null;

    const exact = voiceMembers.find((m) =>
        [m.displayName, m.user?.globalName, m.user?.username]
            .filter(Boolean)
            .some((n) => normalizeNameForMatch(n) === cleaned)
    );
    if (exact) return exact;

    return (
        voiceMembers.find((m) =>
            [m.displayName, m.user?.globalName, m.user?.username]
                .filter(Boolean)
                .some((n) => normalizeNameForMatch(n).includes(cleaned))
        ) || null
    );
}

function buildBossServerContext(guild) {
    if (!guild) return "";
    const channels = [...guild.channels.cache.values()]
        .filter((ch) => ch.isTextBased() && !ch.isDMBased() && !ch.isThread())
        .slice(0, 25)
        .map((ch) => `#${ch.name}`)
        .join(", ");

    const voiceList = [...guild.voiceStates.cache.values()]
        .filter((vs) => vs.channelId && vs.member)
        .map(
            (vs) =>
                `${vs.member.displayName || vs.member.user.username} (@${vs.member.user.username}, di #${vs.channel?.name || "voice"})`
        )
        .join("; ");

    return `\nInfo server saat ini:\n- Daftar channel teks: ${channels || "-"}\n- Yang lagi di voice channel: ${voiceList || "tidak ada"}`;
}

async function executeBossActions(sourceChannel, actions) {
    if (!Array.isArray(actions) || actions.length === 0) return [];
    const notices = [];

    for (const action of actions) {
        if (!action || typeof action !== "object") continue;
        const tipe = String(action.tipe || "").toLowerCase().trim();

        if (tipe === "tambah_aturan" && typeof action.aturan === "string" && action.aturan.trim()) {
            const ruleText = action.aturan.trim().slice(0, 300);
            const exists = bossRules.some(
                (r) => r.rule.toLowerCase() === ruleText.toLowerCase()
            );
            if (!exists) {
                bossRules.push({ rule: ruleText, createdAt: Date.now() });
                if (bossRules.length > 30) {
                    bossRules = bossRules.slice(-30);
                }
                await saveBossRules();
                console.log(`👑 Aturan baru dari Bos disimpan: ${ruleText}`);
            }
        } else if (tipe === "hapus_aturan") {
            const kw = String(action.kata_kunci || "").toLowerCase().trim();
            if (kw === "semua" || kw === "all") {
                bossRules = [];
                await saveBossRules();
                console.log("👑 Semua aturan Bos dihapus");
            } else if (kw) {
                const before = bossRules.length;
                bossRules = bossRules.filter((r) => !r.rule.toLowerCase().includes(kw));
                if (bossRules.length !== before) {
                    await saveBossRules();
                    console.log(`👑 Aturan dengan kata kunci "${kw}" dihapus`);
                }
            }
        } else if (
            tipe === "kirim_chat" &&
            typeof action.channel === "string" &&
            typeof action.pesan === "string" &&
            action.pesan.trim()
        ) {
            const targetChannel = resolveGuildTextChannel(sourceChannel.guild, action.channel);
            if (!targetChannel) {
                notices.push(`eh bos, channel "${action.channel}" gak ketemu nih`);
                continue;
            }
            const msgText = action.pesan.trim().slice(0, 1990);
            try {
                await targetChannel.send(msgText);
                const targetHistory = await loadChannelHistory(targetChannel.id);
                targetHistory.push({ role: "assistant", content: msgText });
                await saveChannelHistory(targetChannel.id, targetHistory);
                console.log(`👑 Kirim chat ke #${targetChannel.name}: ${msgText}`);
            } catch (err) {
                console.warn(`⚠️ Gagal kirim chat ke #${targetChannel.name}:`, err.message);
                notices.push(`gagal kirim chat ke #${targetChannel.name} bos (${err.message})`);
            }
        } else if (tipe === "disconnect_voice" && typeof action.target === "string" && action.target.trim()) {
            const member = findVoiceMemberInGuild(sourceChannel.guild, action.target);
            if (!member) {
                notices.push(`eh bos, "${action.target}" lagi gak ada di voice channel deh`);
                continue;
            }
            try {
                await member.voice.disconnect("Disuruh Gambol ");
                console.log(`👑 Disconnect voice member: ${member.user.tag}`);
            } catch (err) {
                console.warn(`⚠️ Gagal disconnect ${member.user.tag}:`, err.message);
                notices.push(`gagal disconnect ${member.displayName} bos (cek izin Move Members buat bot ya)`);
            }
        }
    }

    return notices;
}

const VOICE_ALONE_TIMEOUT_MS = 2 * 60 * 1000; // 2 menit sendirian -> keluar otomatis
const voiceAloneTimers = new Map();
const musicStates = new Map(); // guildId -> { player, queue, current, textChannel, ytdlpProc, ffmpegProc }

function cleanupMusicProcesses(state) {
    if (!state) return;
    if (state.ffmpegProc) {
        try {
            state.ffmpegProc.kill("SIGKILL");
        } catch { }
        state.ffmpegProc = null;
    }
    if (state.ytdlpProc) {
        try {
            state.ytdlpProc.kill("SIGKILL");
        } catch { }
        state.ytdlpProc = null;
    }
}

function getOrCreateMusicState(guild) {
    let state = musicStates.get(guild.id);
    if (state) return state;

    const player = createAudioPlayer();
    state = {
        player,
        queue: [],
        current: null,
        textChannel: null,
        ytdlpProc: null,
        ffmpegProc: null,
    };

    player.on(AudioPlayerStatus.Idle, () => {
        cleanupMusicProcesses(state);
        state.current = null;
        playNextInQueue(guild).catch((err) =>
            console.warn("⚠️ playNextInQueue error:", err.message)
        );
    });

    player.on("error", (err) => {
        console.warn(`⚠️ AudioPlayer error (${guild.name}):`, err.message);
        cleanupMusicProcesses(state);
        state.current = null;
        playNextInQueue(guild).catch((err2) =>
            console.warn("⚠️ playNextInQueue error:", err2.message)
        );
    });

    musicStates.set(guild.id, state);
    return state;
}

function skipCurrentTrack(guild) {
    const state = musicStates.get(guild.id);
    if (!state) return;
    if (state.player.state.status !== AudioPlayerStatus.Idle) {
        state.player.stop(true);
    } else {
        cleanupMusicProcesses(state);
        state.current = null;
        playNextInQueue(guild).catch((err) =>
            console.warn("⚠️ playNextInQueue error:", err.message)
        );
    }
}

function stopGuildMusic(guildId) {
    const state = musicStates.get(guildId);
    if (!state) return;
    state.queue = [];
    state.current = null;
    cleanupMusicProcesses(state);
    try {
        state.player.stop(true);
    } catch { }
}

const AUDIO_FORMAT_SELECTOR = "251/250/249/bestaudio[acodec=opus]/bestaudio/best";

function getYtDlpBaseArgs() {
    const denoBin = fs.existsSync("/root/.deno/bin/deno")
        ? "deno:/root/.deno/bin/deno"
        : "deno";
    const args = ["-4", "--js-runtimes", denoBin, "--remote-components", "ejs:github"];
    if (fs.existsSync(COOKIES_FILE)) {
        args.push("--cookies", COOKIES_FILE);
    }
    return args;
}

function runYtDlpSearch(target, fallbackLabel) {
    return new Promise((resolve, reject) => {
        const proc = spawn("yt-dlp", [
            ...getYtDlpBaseArgs(),
            "-f",
            AUDIO_FORMAT_SELECTOR,
            "--no-playlist",
            "--dump-single-json",
            "--no-warnings",
            target,
        ]);

        let stdout = "";
        let stderr = "";
        proc.stdout.on("data", (d) => {
            stdout += d.toString();
        });
        proc.stderr.on("data", (d) => {
            stderr += d.toString();
        });

        proc.on("error", (err) => {
            reject(new Error(`yt-dlp belum terinstall atau gagal dijalankan (${err.message})`));
        });

        proc.on("close", (code) => {
            if (code !== 0 || !stdout.trim()) {
                return reject(new Error(stderr.trim() || "Lagu tidak ditemukan"));
            }
            try {
                const data = JSON.parse(stdout);
                const entry = Array.isArray(data.entries) ? data.entries[0] : data;
                if (!entry || (!entry.webpage_url && !entry.url)) {
                    return reject(new Error("Lagu tidak ditemukan"));
                }
                const acodec = String(entry.acodec || "").toLowerCase();
                resolve({
                    title: entry.title || fallbackLabel,
                    url: entry.webpage_url || entry.url,
                    isOpus: acodec.includes("opus"),
                });
            } catch (err) {
                reject(new Error(`Gagal membaca info lagu (${err.message})`));
            }
        });
    });
}

async function resolveSpotifyQuery(spotifyUrl) {
    try {
        const cleanUrl = spotifyUrl.split("?")[0];
        const pageRes = await axios
            .get(cleanUrl, {
                timeout: 5000,
                headers: { "User-Agent": "Mozilla/5.0" },
            })
            .catch(() => null);

        if (pageRes?.data && typeof pageRes.data === "string") {
            const html = pageRes.data;
            const ogTitle = html.match(/property=["']og:title["']\s+content=["']([^"']+)["']/i)?.[1];
            const ogDesc = html.match(/property=["']og:description["']\s+content=["']([^"']+)["']/i)?.[1];
            if (ogTitle) {
                // og:description format biasanya: "Artist · Song · Year"
                const artist = ogDesc ? ogDesc.split("·")[0]?.trim() : "";
                if (artist && !ogTitle.toLowerCase().includes(artist.toLowerCase())) {
                    return `${artist} - ${ogTitle}`;
                }
                return ogTitle;
            }
        }

        const oembedRes = await axios.get(
            `https://open.spotify.com/oembed?url=${encodeURIComponent(cleanUrl)}`,
            { timeout: 5000 }
        );
        if (oembedRes?.data?.title) {
            return String(oembedRes.data.title).trim();
        }
    } catch (err) {
        console.warn("⚠️ Gagal baca metadata Spotify:", err.message);
    }
    return null;
}

function findTrackListInNextData(node) {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node.trackList) && node.trackList.length > 0) {
        return node;
    }
    for (const val of Object.values(node)) {
        if (val && typeof val === "object") {
            const found = findTrackListInNextData(val);
            if (found) return found;
        }
    }
    return null;
}

async function resolveSpotifyInput(spotifyUrl) {
    const match = String(spotifyUrl || "").match(SPOTIFY_URL_REGEX);
    if (!match) return null;

    const kind = match[1].toLowerCase();
    const id = match[2];
    const cleanUrl = match[0].split("?")[0];

    if (kind === "track") {
        const single = await resolveSpotifyQuery(cleanUrl);
        return single ? { type: "track", name: single, queries: [single] } : null;
    }

    try {
        const embedUrl = `https://open.spotify.com/embed/${kind}/${id}`;
        const res = await axios.get(embedUrl, {
            timeout: 7000,
            headers: { "User-Agent": "Mozilla/5.0" },
        });
        const html = typeof res.data === "string" ? res.data : "";
        const nextDataMatch = html.match(
            /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i
        );
        if (nextDataMatch?.[1]) {
            const nextData = JSON.parse(nextDataMatch[1]);
            const entity = findTrackListInNextData(nextData);
            if (entity && Array.isArray(entity.trackList)) {
                const queries = entity.trackList
                    .slice(0, MAX_SPOTIFY_PLAYLIST_TRACKS)
                    .map((t) => {
                        const title = String(t.title || "").trim();
                        const artist = String(t.subtitle || "").replace(/\u00a0/g, " ").trim();
                        if (!title) return "";
                        return artist ? `${artist} - ${title}` : title;
                    })
                    .filter(Boolean);

                if (queries.length > 0) {
                    return {
                        type: kind,
                        name: String(entity.name || entity.title || "").trim() || kind,
                        queries,
                    };
                }
            }
        }
    } catch (err) {
        console.warn(`⚠️ Gagal membaca ${kind} Spotify:`, err.message);
    }

    return null;
}

async function searchYoutubeTrack(query) {
    let trimmed = String(query || "").trim();
    if (!trimmed) throw new Error("Judul atau link lagu kosong");

    const spotifyMatch = trimmed.match(SPOTIFY_URL_REGEX);
    if (spotifyMatch) {
        const resolvedTitle = await resolveSpotifyQuery(spotifyMatch[0]);
        if (!resolvedTitle) {
            throw new Error("Gagal membaca judul lagu dari link Spotify");
        }
        console.log(`🟢 Spotify resolved -> "${resolvedTitle}"`);
        trimmed = resolvedTitle;
    }

    const isUrl = /^https?:\/\//i.test(trimmed);
    const target = isUrl ? trimmed : `ytsearch1:${trimmed}`;
    return runYtDlpSearch(target, trimmed);
}

async function playNextInQueue(guild) {
    const state = musicStates.get(guild.id);
    if (!state) return;

    if (state.queue.length === 0) {
        state.current = null;
        return;
    }

    const conn = getVoiceConnection(guild.id);
    if (!conn) {
        state.queue = [];
        state.current = null;
        return;
    }

    const track = state.queue.shift();
    state.current = track;
    cleanupMusicProcesses(state);

    // Lazy-load lagu dari antrean playlist saat gilirannya tiba
    if (!track.url && track.searchQuery) {
        let lazyLoader = track.loaderMsg || null;
        track.loaderMsg = null;
        if (!lazyLoader && state.textChannel) {
            lazyLoader = await state.textChannel
                .send(`⏳ Lagi muat antrean berikutnya: **${track.title}**...`)
                .catch(() => null);
        }
        try {
            const resolved = await runYtDlpSearch(`ytsearch1:${track.searchQuery}`, track.title);
            // Pastikan state belum di-stop atau di-skip saat proses pencarian
            if (state.current !== track || !getVoiceConnection(guild.id)) {
                if (lazyLoader) lazyLoader.delete().catch(() => { });
                return;
            }
            track.title = resolved.title;
            track.url = resolved.url;
            track.isOpus = resolved.isOpus;
            track.loaderMsg = lazyLoader;
        } catch (err) {
            console.warn(`⚠️ Gagal muat antrean "${track.searchQuery}":`, err.message);
            if (lazyLoader) {
                lazyLoader.edit(`⏭️ Lewati **${track.title}** (gagal dimuat)`).catch(() => { });
            } else if (state.textChannel) {
                state.textChannel
                    .send(`⏭️ Lewati **${track.title}** (gagal dimuat)`)
                    .catch(() => { });
            }
            state.current = null;
            return playNextInQueue(guild);
        }
    }

    const ytdlpProc = spawn("yt-dlp", [
        ...getYtDlpBaseArgs(),
        "-f",
        AUDIO_FORMAT_SELECTOR,
        "--no-playlist",
        "--no-warnings",
        "--retries",
        "infinite",
        "--fragment-retries",
        "infinite",
        "--retry-sleep",
        "1",
        "--socket-timeout",
        "15",
        "-o",
        "-",
        track.url,
    ]);

    const ffmpegArgs = [
        "-loglevel",
        "error",
        "-fflags",
        "+genpts+discardcorrupt",
        "-i",
        "pipe:0",
        "-vn",
        "-f",
        "ogg",
    ];
    if (track.isOpus) {
        ffmpegArgs.push("-c:a", "copy");
    } else {
        ffmpegArgs.push("-c:a", "libopus", "-b:a", "96k", "-ar", "48000", "-ac", "2");
    }
    ffmpegArgs.push("pipe:1");

    const ffmpegProc = spawn("ffmpeg", ffmpegArgs);

    state.ytdlpProc = ytdlpProc;
    state.ffmpegProc = ffmpegProc;

    ytdlpProc.stdout.pipe(ffmpegProc.stdin);
    ytdlpProc.stdout.on("error", () => { });
    ffmpegProc.stdin.on("error", () => { });

    let ytdlpErr = "";
    let ffmpegErr = "";
    ytdlpProc.stderr.on("data", (d) => {
        if (ytdlpErr.length < 500) ytdlpErr += d.toString();
    });
    ffmpegProc.stderr.on("data", (d) => {
        if (ffmpegErr.length < 500) ffmpegErr += d.toString();
    });

    ytdlpProc.on("close", (code, signal) => {
        if (code !== 0 && signal !== "SIGKILL") {
            console.warn(`⚠️ yt-dlp berhenti (code=${code}): ${ytdlpErr.trim() || "-"}`);
        }
    });
    ffmpegProc.on("close", (code, signal) => {
        if (code !== 0 && signal !== "SIGKILL") {
            console.warn(`⚠️ ffmpeg berhenti (code=${code}): ${ffmpegErr.trim() || "-"}`);
        }
    });

    ytdlpProc.on("error", (err) => {
        console.warn("⚠️ yt-dlp stream error:", err.message);
    });
    ffmpegProc.on("error", (err) => {
        console.warn("⚠️ ffmpeg stream error:", err.message);
    });

    const resource = createAudioResource(ffmpegProc.stdout, {
        inputType: StreamType.OggOpus,
    });

    conn.subscribe(state.player);
    state.player.play(resource);
    console.log(`🎵 Memutar di ${guild.name}: ${track.title}`);

    if (track.loaderMsg) {
        const loader = track.loaderMsg;
        track.loaderMsg = null;
        loader.edit(`🎵 Lagi muter: **${track.title}**`).catch(() => {
            if (state.textChannel) {
                state.textChannel.send(`🎵 Lagi muter: **${track.title}**`).catch(() => { });
            }
        });
    } else if (state.textChannel) {
        state.textChannel.send(`🎵 Lagi muter: **${track.title}**`).catch(() => { });
    }
}

function connectToGuildVoice(guild, targetVoice) {
    clearVoiceAloneTimer(guild.id);
    const existing = getVoiceConnection(guild.id);
    if (existing && existing.joinConfig?.channelId === targetVoice.id) {
        return existing;
    }
    const connection = joinVoiceChannel({
        channelId: targetVoice.id,
        guildId: guild.id,
        adapterCreator: guild.voiceAdapterCreator,
        selfDeaf: false,
        selfMute: false,
    });
    connection.on(VoiceConnectionStatus.Disconnected, () => {
        clearVoiceAloneTimer(guild.id);
        stopGuildMusic(guild.id);
        try {
            connection.destroy();
        } catch { }
    });
    console.log(`🔊 Gabung voice channel #${targetVoice.name}`);
    setTimeout(() => checkVoiceAloneState(guild), 1500);
    return connection;
}

function clearVoiceAloneTimer(guildId) {
    const existing = voiceAloneTimers.get(guildId);
    if (existing) {
        clearTimeout(existing);
        voiceAloneTimers.delete(guildId);
    }
}

function checkVoiceAloneState(guild) {
    if (!guild) return;
    const connection = getVoiceConnection(guild.id);
    if (!connection) {
        clearVoiceAloneTimer(guild.id);
        return;
    }

    const botChannelId = guild.members.me?.voice?.channelId || connection.joinConfig?.channelId;
    const voiceChannel = botChannelId ? guild.channels.cache.get(botChannelId) : null;
    if (!voiceChannel) {
        clearVoiceAloneTimer(guild.id);
        return;
    }

    const humanCount = voiceChannel.members.filter((m) => !m.user.bot).size;

    if (humanCount === 0) {
        if (!voiceAloneTimers.has(guild.id)) {
            console.log(`⏳ Sendirian di voice #${voiceChannel.name}, tunggu 2 menit sebelum keluar`);
            const timer = setTimeout(() => {
                voiceAloneTimers.delete(guild.id);
                const conn = getVoiceConnection(guild.id);
                if (!conn) return;
                const chId = guild.members.me?.voice?.channelId || conn.joinConfig?.channelId;
                const ch = chId ? guild.channels.cache.get(chId) : null;
                const humansNow = ch ? ch.members.filter((m) => !m.user.bot).size : 0;
                if (humansNow === 0) {
                    stopGuildMusic(guild.id);
                    conn.destroy();
                    console.log(`👋 Keluar dari voice #${ch?.name || chId} karena sendirian 2 menit`);
                }
            }, VOICE_ALONE_TIMEOUT_MS);
            voiceAloneTimers.set(guild.id, timer);
        }
    } else {
        if (voiceAloneTimers.has(guild.id)) {
            console.log(`👥 Ada orang di voice #${voiceChannel.name}, timer keluar dibatalkan`);
            clearVoiceAloneTimer(guild.id);
        }
    }
}

function resolveGuildVoiceChannel(guild, query, requesterUserId) {
    if (!guild) return null;
    const voiceChannels = [...guild.channels.cache.values()].filter(
        (ch) => typeof ch.isVoiceBased === "function" && ch.isVoiceBased()
    );
    if (voiceChannels.length === 0) return null;

    const raw = String(query || "").trim();
    if (raw) {
        const idMatch = raw.match(/\d{15,22}/);
        if (idMatch) {
            const byId = voiceChannels.find((ch) => ch.id === idMatch[0]);
            if (byId) return byId;
        }

        const cleaned = normalizeNameForMatch(raw.replace(/^#/, ""));
        if (cleaned) {
            const exact = voiceChannels.find((ch) => normalizeNameForMatch(ch.name) === cleaned);
            if (exact) return exact;

            const partial =
                voiceChannels.find((ch) => normalizeNameForMatch(ch.name).includes(cleaned)) ||
                voiceChannels.find((ch) => cleaned.includes(normalizeNameForMatch(ch.name)));
            if (partial) return partial;
        }
    }

    // Jika tidak menyebut nama channel, ikut ke voice channel pengirim pesan
    if (requesterUserId) {
        const requesterChannel = guild.voiceStates.cache.get(requesterUserId)?.channel;
        if (requesterChannel) return requesterChannel;
    }

    return null;
}

function buildVoiceServerContext(guild) {
    if (!guild) return "";
    const voiceChannels = [...guild.channels.cache.values()]
        .filter((ch) => typeof ch.isVoiceBased === "function" && ch.isVoiceBased())
        .slice(0, 20)
        .map((ch) => `${ch.name} (${ch.members.filter((m) => !m.user.bot).size} orang)`)
        .join(", ");
    return voiceChannels ? `\nDaftar voice channel di server: ${voiceChannels}` : "";
}

function buildMusicStatusContext(guild) {
    if (!guild) return "";
    const state = musicStates.get(guild.id);
    if (!state || (!state.current && state.queue.length === 0)) {
        return "\nStatus musik saat ini: TIDAK ADA lagu yang sedang diputar.";
    }
    const queueNames = state.queue.slice(0, 5).map((t) => t.title).join(" | ");
    return `\nStatus musik saat ini: SEDANG MEMUTAR "${state.current?.title || "-"}" (antrean: ${state.queue.length}${queueNames ? `: ${queueNames}` : ""}).`;
}

async function executeVoiceActions(sourceChannel, actions, requesterUserId, contextText = "") {
    if (!Array.isArray(actions) || actions.length === 0 || !sourceChannel?.guild) return [];
    const guild = sourceChannel.guild;
    const notices = [];
    const wantsReplaceFromText =
        /\b(ganti|tuker|tukar)\b/i.test(contextText) &&
        !/\b(antre|antri|antrean|selanjutnya|berikutnya)\b/i.test(contextText);

    for (const action of actions) {
        if (!action || typeof action !== "object") continue;
        const tipe = String(action.tipe || "").toLowerCase().trim();

        if (tipe === "join_voice") {
            const targetVoice = resolveGuildVoiceChannel(guild, action.channel, requesterUserId);
            if (!targetVoice) {
                notices.push("eh voice channelnya gak ketemu nih, sebutin nama voice channelnya atau masuk voice dulu ya");
                continue;
            }
            if (!targetVoice.joinable) {
                notices.push(`gak punya izin masuk ke voice #${targetVoice.name} nih (cek permission Connect ya)`);
                continue;
            }
            try {
                connectToGuildVoice(guild, targetVoice);
            } catch (err) {
                console.warn(`⚠️ Gagal gabung voice #${targetVoice.name}:`, err.message);
                notices.push(`gagal masuk voice #${targetVoice.name} nih`);
            }
        } else if (tipe === "leave_voice") {
            const conn = getVoiceConnection(guild.id);
            clearVoiceAloneTimer(guild.id);
            stopGuildMusic(guild.id);
            if (conn) {
                conn.destroy();
                console.log("👋 Keluar dari voice channel atas permintaan chat");
            }
        } else if (tipe === "play_music" && typeof action.query === "string" && action.query.trim()) {
            const existingState = musicStates.get(guild.id);
            const hasExplicitMusicAsk =
                PLAY_INTENT_REGEX.test(contextText) ||
                SPOTIFY_URL_REGEX.test(contextText) ||
                /https?:\/\/(www\.)?(youtube\.com|youtu\.be)/i.test(contextText) ||
                /\b(req|request|minta|cariin|dengerin|nyetel|tambahin|masukin)\b/i.test(contextText);

            if (existingState?.current && !hasExplicitMusicAsk) {
                console.log(`🛡️ Abaikan play_music tanpa permintaan eksplisit: "${contextText}"`);
                continue;
            }

            let conn = getVoiceConnection(guild.id);
            if (!conn) {
                const targetVoice = resolveGuildVoiceChannel(guild, action.channel, requesterUserId);
                if (!targetVoice) {
                    notices.push("masuk voice channel dulu ya atau sebutin nama voice channelnya biar bisa kuputerin");
                    continue;
                }
                if (!targetVoice.joinable) {
                    notices.push(`gak punya izin masuk ke voice #${targetVoice.name} nih`);
                    continue;
                }
                conn = connectToGuildVoice(guild, targetVoice);
            }

            const spotifyMatch = action.query.match(SPOTIFY_URL_REGEX);
            const isSpotifyPlaylist =
                spotifyMatch && ["playlist", "album"].includes(spotifyMatch[1].toLowerCase());
            const displayQuery = spotifyMatch
                ? isSpotifyPlaylist
                    ? "playlist/album Spotify"
                    : "lagu dari Spotify"
                : action.query.trim().slice(0, 80);
            const loaderFrames = [
                `⏳ Lagi nyari & muat **${displayQuery}**`,
                `⏳ Lagi nyari & muat **${displayQuery}**.`,
                `⏳ Lagi nyari & muat **${displayQuery}**..`,
                `⏳ Lagi nyari & muat **${displayQuery}**...`,
            ];
            let frameIdx = 0;
            const loaderMsg = await sourceChannel.send(loaderFrames[0]).catch(() => null);
            const loaderTimer = loaderMsg
                ? setInterval(() => {
                      frameIdx = (frameIdx + 1) % loaderFrames.length;
                      loaderMsg.edit(loaderFrames[frameIdx]).catch(() => { });
                  }, 1800)
                : null;
            const stopLoaderTimer = () => {
                if (loaderTimer) clearInterval(loaderTimer);
            };

            try {
                const state = getOrCreateMusicState(guild);
                state.textChannel = sourceChannel;
                conn.subscribe(state.player);

                if (isSpotifyPlaylist) {
                    const resolvedList = await resolveSpotifyInput(spotifyMatch[0]);
                    stopLoaderTimer();
                    if (!resolvedList || resolvedList.queries.length === 0) {
                        throw new Error("Playlist/album Spotify kosong atau tidak bisa dibaca");
                    }

                    const lazyTracks = resolvedList.queries.map((q) => ({
                        title: q,
                        searchQuery: q,
                        url: null,
                        isOpus: true,
                    }));

                    const isBusy =
                        state.current || state.player.state.status !== AudioPlayerStatus.Idle;
                    if (isBusy) {
                        if (action.ganti || wantsReplaceFromText) {
                            lazyTracks[0].loaderMsg = loaderMsg;
                            state.queue.unshift(...lazyTracks);
                            skipCurrentTrack(guild);
                            notices.push(
                                `📃 Mengganti ke **${lazyTracks.length} lagu** dari Spotify (${resolvedList.name})`
                            );
                        } else {
                            state.queue.push(...lazyTracks);
                            const queueText = `🎶 Masuk antrean **${lazyTracks.length} lagu** dari Spotify (**${resolvedList.name}**)`;
                            if (loaderMsg) {
                                await loaderMsg.edit(queueText).catch(() => notices.push(queueText));
                            } else {
                                notices.push(queueText);
                            }
                        }
                    } else {
                        lazyTracks[0].loaderMsg = loaderMsg;
                        state.queue.push(...lazyTracks);
                        if (lazyTracks.length > 1) {
                            notices.push(
                                `📃 Dimuat **${lazyTracks.length} lagu** dari Spotify (**${resolvedList.name}**, sisa antrean akan dimuat otomatis saat giliran)`
                            );
                        }
                        playNextInQueue(guild);
                    }
                    continue;
                }

                const track = await searchYoutubeTrack(action.query);
                stopLoaderTimer();

                const isSameCurrent =
                    state.current &&
                    state.current.url === track.url &&
                    !action.ganti &&
                    !wantsReplaceFromText &&
                    !/\b(lagi|ulang|ulangi|antre|antri|queue|double)\b/i.test(contextText);

                if (isSameCurrent) {
                    console.log(`🛡️ Abaikan duplikat lagu yang sedang diputar: ${track.title}`);
                    if (loaderMsg) loaderMsg.delete().catch(() => { });
                    continue;
                }

                if (state.current || state.player.state.status !== AudioPlayerStatus.Idle) {
                    if (action.ganti || wantsReplaceFromText) {
                        track.loaderMsg = loaderMsg;
                        state.queue.unshift(track);
                        skipCurrentTrack(guild);
                    } else {
                        state.queue.push(track);
                        const queueText = `🎶 Masuk antrean (#${state.queue.length}): **${track.title}**`;
                        if (loaderMsg) {
                            await loaderMsg.edit(queueText).catch(() => notices.push(queueText));
                        } else {
                            notices.push(queueText);
                        }
                    }
                } else {
                    track.loaderMsg = loaderMsg;
                    state.queue.push(track);
                    playNextInQueue(guild);
                }
            } catch (err) {
                stopLoaderTimer();
                console.warn("⚠️ Gagal play lagu:", err.message);
                const errText = `❌ Gagal muter **${displayQuery}** nih (${err.message.slice(0, 150)})`;
                if (loaderMsg) {
                    await loaderMsg.edit(errText).catch(() => notices.push(errText));
                } else {
                    notices.push(errText);
                }
            }
        } else if (tipe === "skip_music") {
            const state = musicStates.get(guild.id);
            if (!state || !state.current) {
                notices.push("lagi gak ada lagu yang diputer nih");
            } else {
                const skipped = state.current.title;
                skipCurrentTrack(guild);
                notices.push(`⏭️ Skip **${skipped}**`);
            }
        } else if (tipe === "stop_music") {
            const state = musicStates.get(guild.id);
            if (!state || (!state.current && state.queue.length === 0)) {
                notices.push("lagi gak ada lagu yang diputer kok");
            } else {
                stopGuildMusic(guild.id);
                notices.push("⏹️ Lagu dimatiin & antrean dikosongin");
            }
        }
    }

    return notices;
}

function loadMemberProfiles() {
    try {
        const raw = fs.readFileSync(MEMBER_PROFILES_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? parsed
            : {};
    } catch {
        return {};
    }
}

let memberProfiles = loadMemberProfiles();
const analyzingMembers = new Set();

async function saveMemberProfiles() {
    try {
        await fs.promises.mkdir(CACHE_DIR, { recursive: true });
        await fs.promises.writeFile(
            MEMBER_PROFILES_FILE,
            JSON.stringify(memberProfiles, null, 2),
            "utf8"
        );
    } catch (err) {
        console.warn("⚠️ Gagal menyimpan member-profiles.json:", err.message);
    }
}

async function analyzeMemberProfile(userId) {
    if (!process.env.OPENROUTER_API_KEY || analyzingMembers.has(userId)) return;
    const profile = memberProfiles[userId];
    if (!profile || profile.sampleMessages.length < 3) return;

    analyzingMembers.add(userId);
    try {
        const aliasText =
            profile.knownNames.length > 1
                ? profile.knownNames.join(", ")
                : profile.currentName;
        const samplesText = profile.sampleMessages
            .map((m) => `- "${m}"`)
            .join("\n");

        const res = await axios.post(
            "https://openrouter.ai/api/v1/chat/completions",
            {
                model: OPENROUTER_MODEL,
                messages: [
                    {
                        role: "system",
                        content:
                            'Kamu membantu meringkas karakter/modelan teman di server Discord dari contoh chatnya. Keluarkan HANYA JSON valid: {"panggilan": "panggilan santai pendek", "karakter": "1 kalimat singkat soal gaya bicara/sifat/humor dia", "catatan": ["maksimal 3 fakta singkat tentang hobi/kebiasaan dia"]}. Tulis dalam bahasa Indonesia santai & ringkas.',
                    },
                    {
                        role: "user",
                        content: `Nama saat ini: ${profile.currentName}\nNama/alias yang pernah dipakai: ${aliasText}\nProfil sebelumnya: ${profile.vibe || "-"} | ${Array.isArray(profile.notes) ? profile.notes.join("; ") : "-"}\nContoh chat terbaru:\n${samplesText}`,
                    },
                ],
                temperature: 0.4,
                max_tokens: 180,
            },
            {
                headers: {
                    Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
                    "Content-Type": "application/json",
                },
                timeout: 10000,
            }
        );

        const raw = res.data?.choices?.[0]?.message?.content || "";
        const match = raw.match(/\{[\s\S]*\}/);
        if (!match) return;
        const parsed = JSON.parse(match[0]);

        if (typeof parsed.panggilan === "string" && parsed.panggilan.trim()) {
            profile.preferredCall = parsed.panggilan.trim().slice(0, 30);
        }
        if (typeof parsed.karakter === "string" && parsed.karakter.trim()) {
            profile.vibe = parsed.karakter.trim().slice(0, 140);
        }
        if (Array.isArray(parsed.catatan)) {
            profile.notes = parsed.catatan
                .map((n) => String(n || "").trim().slice(0, 80))
                .filter(Boolean)
                .slice(0, 3);
        }
        profile.lastAnalyzedCount = profile.messageCount;
        await saveMemberProfiles();
        console.log(`🧩 Profil karakter diperbarui: ${profile.currentName} (${profile.vibe || "-"})`);
    } catch {
        // Analisis karakter bersifat background, abaikan jika gagal
    } finally {
        analyzingMembers.delete(userId);
    }
}

async function trackMemberMessage(user, member, rawText, triggerAnalyze = true) {
    if (!user || user.bot) return;

    const userId = user.id;
    const currentName =
        member?.displayName || user.globalName || user.username || "Unknown";

    let profile = memberProfiles[userId];
    if (!profile) {
        profile = {
            userId,
            username: user.username || "",
            currentName,
            knownNames: [],
            preferredCall: "",
            vibe: "",
            notes: [],
            sampleMessages: [],
            messageCount: 0,
            lastAnalyzedCount: 0,
            lastSeenAt: 0,
        };
        memberProfiles[userId] = profile;
    }

    profile.username = user.username || profile.username;
    profile.currentName = currentName;
    profile.lastSeenAt = Date.now();
    profile.messageCount = (profile.messageCount || 0) + 1;

    // Catat semua nama/alias yang pernah dipakai akun ini (berdasarkan User ID, jadi tetap kenal walau ganti nickname!)
    const candidateNames = [member?.displayName, user.globalName, user.username]
        .map((n) => (n || "").trim())
        .filter(Boolean);

    for (const name of candidateNames) {
        const exists = profile.knownNames.some(
            (existing) => existing.toLowerCase() === name.toLowerCase()
        );
        if (!exists) {
            profile.knownNames.push(name);
        }
    }
    if (profile.knownNames.length > 6) {
        profile.knownNames = profile.knownNames.slice(-6);
    }

    // Simpan contoh kalimat bersih untuk mempelajari karakter/modelan anak ini
    const cleaned = (rawText || "")
        .replace(/<@!?\d+>/g, "")
        .replace(/\s+/g, " ")
        .trim();
    if (
        cleaned &&
        !cleaned.startsWith("/") &&
        !/^https?:\/\/\S+$/i.test(cleaned) &&
        cleaned.length >= 4 &&
        cleaned.length <= 180
    ) {
        const lower = cleaned.toLowerCase();
        profile.sampleMessages = profile.sampleMessages.filter(
            (s) => s.toLowerCase() !== lower
        );
        profile.sampleMessages.push(cleaned);
        if (profile.sampleMessages.length > MAX_MEMBER_SAMPLES) {
            profile.sampleMessages = profile.sampleMessages.slice(-MAX_MEMBER_SAMPLES);
        }
    }

    await saveMemberProfiles();

    // Jalankan analisis karakter di background secara berkala
    if (
        triggerAnalyze &&
        profile.sampleMessages.length >= 4 &&
        (profile.lastAnalyzedCount === 0 ||
            profile.messageCount - profile.lastAnalyzedCount >= MEMBER_ANALYZE_INTERVAL)
    ) {
        analyzeMemberProfile(userId).catch(() => { });
    }
}

function buildMemberProfilesPromptSection(history) {
    const activeUserIds = [
        ...new Set(
            history
                .map((h) => h.userId)
                .filter((id) => id && memberProfiles[id])
        ),
    ].slice(-8);

    if (activeUserIds.length === 0) return "";

    const lines = activeUserIds.map((id) => {
        const p = memberProfiles[id];
        const otherNames = p.knownNames.filter(
            (n) => n.toLowerCase() !== (p.currentName || "").toLowerCase()
        );
        const aliasPart =
            otherNames.length > 0 ? ` (juga dikenal: ${otherNames.join(", ")})` : "";
        const callPart = p.preferredCall ? ` | panggilan: ${p.preferredCall}` : "";
        const vibePart = p.vibe ? ` | karakter: ${p.vibe}` : "";
        const notesPart =
            Array.isArray(p.notes) && p.notes.length > 0
                ? ` | catatan: ${p.notes.join("; ")}`
                : "";
        return `- ${p.currentName}${aliasPart}${callPart}${vibePart}${notesPart}`;
    });

    return `\n\nKenalan / profil anak-anak yang lagi ada di obrolan ini (ingat identitas mereka walau ganti nickname, dan sesuaikan gaya ngobrolmu dengan karakter masing-masing):\n${lines.join("\n")}`;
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
                const isMsgBoss = isBossUser(msg.author, msg.member);
                if (isMsgBoss) {
                    await recordBossStyleSample(msg.content);
                }
                await trackMemberMessage(msg.author, msg.member, msg.content, false);
                const bossPrefix = isMsgBoss ? "[BOS / Gambol ] " : "";
                const timeStr = formatWibTime(msg.createdTimestamp);
                seeded.push({
                    role: "user",
                    content: `[${timeStr}] ${bossPrefix}${name}: ${contentText}`,
                    msgId: msg.id,
                    userId: msg.author.id,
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
        .replace(/^(gambot|mbot|mbol|gambol|gimbil|pambol|pakmbol|kamu)\s*:\s*/i, "")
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

// Daftar Channel ID yang diizinkan (pisahkan koma di .env, atau isi * / kosongkan untuk semua channel server)
const rawAllowedChannels = (process.env.ALLOWED_CHANNEL_IDS || "").trim();
const allowAllGuildChannels =
    rawAllowedChannels === "" ||
    rawAllowedChannels === "*" ||
    rawAllowedChannels.toUpperCase() === "ALL";

const allowedChannelIds = new Set(
    allowAllGuildChannels
        ? []
        : rawAllowedChannels
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean)
);

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates,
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
    if (allowAllGuildChannels) {
        console.log("📡 Aktif di SEMUA channel server");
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

client.on("voiceStateUpdate", (oldState, newState) => {
    const guild = newState.guild || oldState.guild;
    if (!guild) return;
    checkVoiceAloneState(guild);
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
    const { channel, items, isDirect, isBossCommand, isBossConvo, firstMessageId } = entry;
    const now = Date.now();
    const activity = getChannelActivity(channelId);
    const channelLabel = channel.name || channelId;
    const isBossEngaged = isBossCommand || isBossConvo;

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
                userId: item.userId,
            });
        }
        const trimmedHistory = channelHistory.slice(-MAX_HISTORY);
        await saveChannelHistory(channelId, trimmedHistory);

        // Jika Gambol  lagi aktif ngobrol sama orang lain atau menyuruh diam, bot TIDAK ikut campur (kecuali Bos manggil/lagi ngobrol bareng bot)
        const isBossActive = now - activity.lastBossChatAt < BOSS_ACTIVE_WINDOW_MS;
        const isBossSilenced = now < activity.bossSilencedUntil;
        if (!isBossEngaged && (isBossActive || isBossSilenced)) {
            console.log(
                `👑 [#${channelLabel}] ${isBossSilenced ? "Sedang nurut perintah diam Bos" : "Gambol  lagi aktif chat"} — bot tidak ikut campur`
            );
            return;
        }

        const isActiveConvo = now - activity.lastBotReplyAt < ACTIVE_CONVO_WINDOW_MS;

        // Jika sedang mode mantau (tidak dipanggil & bukan obrolan aktif), batasi frekuensi evaluasi agar tidak spam
        if (!isDirect && !isBossEngaged && !isActiveConvo) {
            if (now - activity.lastLurkCheckAt < LURK_COOLDOWN_MS) {
                console.log(`👀 [#${channelLabel}] Pantau dulu (cooldown mantau)`);
                return;
            }
            activity.lastLurkCheckAt = now;
        }

        if (!process.env.OPENROUTER_API_KEY) {
            throw new Error("OPENROUTER_API_KEY tidak ditemukan");
        }

        const latestItemText = String(items[items.length - 1]?.content || "");
        const latestRawText = String(items[items.length - 1]?.rawText || latestItemText);
        const hasMusicKeyword =
            PLAY_INTENT_REGEX.test(latestRawText) || SPOTIFY_URL_REGEX.test(latestRawText);
        const playIntentNote = hasMusicKeyword
            ? `\n\n⚠️ PESAN TERAKHIR KEMUNGKINAN PERMINTAAN MUSIK (play/ganti/skip/stop/antrean). Kalau memang begitu, WAJIB sertakan field "aksi" di JSON output SEKARANG (jangan cuma balas teks doang tanpa "aksi"!):\n- Skip/lewati: "aksi": [{"tipe": "skip_music"}]\n- Stop/matiin lagu: "aksi": [{"tipe": "stop_music"}]\n- Ganti lagu yang sedang main: "aksi": [{"tipe": "play_music", "query": "Artis - Judul Lagu Spesifik atau link", "ganti": true}]\n- Putar/tambah ke antrean: "aksi": [{"tipe": "play_music", "query": "Artis - Judul Lagu Spesifik atau link"}]\nContoh output lengkap saat disuruh play lagu:\n{"balas": true, "kecepatan": "cepat", "reply_ke": null, "perintah_diam": false, "aksi": [{"tipe": "play_music", "query": "Samsons - Di Ujung Jalan"}], "pesan": ["bentar yak tak puterin"]}\nPENTING: "query" WAJIB berupa Nama Artis - Judul Lagu yang nyata & spesifik (kalau disuruh "yang tadi", ambil judulnya dari chat/ingatan sebelumnya), atau link Spotify (track/playlist/album) apa adanya.`
            : "";

        const voiceActionGuide = `\nKhusus voice & musik: HANYA keluarkan aksi jika pesan TERBARU secara eksplisit menyuruh masuk/keluar voice atau putar/ganti/skip/stop lagu. JANGAN memanggil play_music jika pesan terbaru hanya mengomentari lagu yang sedang main (misal "sedih banget", "enak nih", "galau", "wkwk") atau mengulangi perintah dari chat sebelumnya:\n- Gabung voice channel: {"tipe": "join_voice", "channel": "nama voice channel (kosongkan jika ikut ke voice mereka)"}\n- Keluar dari voice channel: {"tipe": "leave_voice"}\n- Putar/ganti lagu (judul spesifik/link YouTube/link Spotify): {"tipe": "play_music", "query": "Artis - Judul Lagu atau link", "ganti": true/false, "channel": "nama voice (opsional)"}\n- Skip lagu: {"tipe": "skip_music"}\n- Stop lagu: {"tipe": "stop_music"}${buildVoiceServerContext(channel.guild)}${buildMusicStatusContext(channel.guild)}`;

        const bossActionGuide = `\nKhusus perintah dari Bos: jika pesan TERBARU dari Bos secara eksplisit menyuruh salah satu aksi di bawah, WAJIB langsung sertakan di array "aksi" JSON. JANGAN ulangi aksi dari pesan lama dan JANGAN panggil play_music kalau Bos hanya mengomentari lagu atau ngobrol biasa:\n1) Menyimpan aturan/instruksi tetap (misal "kalau ada yang tanya X, jawab Y"): {"tipe": "tambah_aturan", "aturan": "instruksi lengkapnya"}\n2) Menghapus aturan tetap: {"tipe": "hapus_aturan", "kata_kunci": "kata kunci atau semua"}\n3) Mengirim chat ke channel lain: {"tipe": "kirim_chat", "channel": "nama atau id channel", "pesan": "isi chat yang dikirim"}\n4) Mengeluarkan/disconnect seseorang dari voice channel: {"tipe": "disconnect_voice", "target": "nama/username/mention orangnya"}\n5) Masuk/gabung atau keluar voice channel: {"tipe": "join_voice", "channel": "nama voice (opsional)"} / {"tipe": "leave_voice"}\n6) Putar, ganti, skip, atau stop lagu: {"tipe": "play_music", "query": "Artis - Judul Lagu atau link", "ganti": true/false, "channel": "nama voice (opsional)"} / {"tipe": "skip_music"} / {"tipe": "stop_music"}\nJika pesan terbaru tidak menyuruh aksi apa pun, jangan sertakan "aksi" atau isi [].${buildBossServerContext(channel.guild)}${buildVoiceServerContext(channel.guild)}${buildMusicStatusContext(channel.guild)}`;

        let situationNote;
        if (isBossCommand) {
            situationNote = `Channel saat ini: #${channelLabel}. Situasi: BOS kamu ([BOS / Gambol ]) baru saja memanggilmu ("mbol"/"gambol"/dll) atau memberimu perintah langsung! Sahut dengan akrab & 100% nurut apa pun yang Bos suruh. Jika Bos menyuruhmu diam / jangan ikut campur, set "perintah_diam": true.${bossActionGuide}\nKeluarkan JSON valid.`;
        } else if (isBossConvo) {
            situationNote = `Channel saat ini: #${channelLabel}. Situasi: Kamu sedang terlibat obrolan langsung dengan BOS kamu ([BOS / Gambol ]). Kalau pesan Bos masih nyambung ngobrol sama kamu, langsung nyahut dengan akrab & nurut (dan jika Bos menyuruhmu diam, set "perintah_diam": true).${bossActionGuide}\nKalau ternyata Bos sudah beralih ngobrol ke orang lain di channel atau obrolan kalian selesai, keluarkan {"balas": false, "perintah_diam": false}.`;
        } else if (isDirect) {
            situationNote = `Channel saat ini: #${channelLabel}. Situasi: Kamu baru saja dipanggil/di-mention/di-reply langsung. Perhatikan baik-baik siapa yang memanggilmu dan konteks obrolan sebelumnya, lalu balas dengan natural (keluarkan JSON valid).${voiceActionGuide}`;
        } else if (isActiveConvo) {
            situationNote = `Channel saat ini: #${channelLabel}. Situasi: Kamu baru saja ikut ngobrol di channel ini. Kamu TIDAK harus membalas setiap chat—hanya balas jika pesan terakhir memang layak dibalas dan masih nyambung ke kamu. Kalau cuma tanggapan singkat/penutup ('oke', 'sip', 'wkwk', 'oh gitu', 'haha') atau obrolan sudah selesai / orang lain ngobrol sendiri, WAJIB diam dengan {"balas": false, "perintah_diam": false}.${voiceActionGuide}`;
        } else {
            situationNote = `Channel saat ini: #${channelLabel}. Situasi: Kamu sedang mantau chat di channel (tidak dipanggil langsung). Jadilah SANGAT selektif! Mayoritas chat (80%+) cukup kamu biarkan dengan {"balas": false, "perintah_diam": false}. Hanya balas kalau pesannya beneran layak ditanggapi: pertanyaan terbuka ke channel, topik yang seru banget buat kamu komentari, atau celah becanda yang pas (pilih kecepatan "sedang" atau "lama").`;
        }

        const { messages: llmMessages, refMap } = buildMessagesWithRefs(trimmedHistory);
        const bossRulesSection = buildBossRulesPromptSection();
        const bossStyleSection = buildBossStylePromptSection();
        const memberProfilesSection = buildMemberProfilesPromptSection(trimmedHistory);

        // Lampirkan visual gambar / GIF / stiker dari pesan terbaru jika ada (multimodal vision)
        const visionCount = await attachVisionMediaToMessages(
            channel,
            items,
            llmMessages,
            refMap
        );
        if (visionCount > 0) {
            console.log(`🖼️ [#${channelLabel}] Membaca ${visionCount} visual (gambar/GIF/stiker)`);
        }

        // Minta AI memutuskan diam/balas, kecepatan, target reply, dan isi pesan TANPA memicu typing dulu
        const response = await axios.post(
            "https://openrouter.ai/api/v1/chat/completions",
            {
                model: OPENROUTER_MODEL,
                messages: [
                    {
                        role: "system",
                        content: `${SYSTEM_PROMPT}${bossRulesSection}${bossStyleSection}${memberProfilesSection}\n\n${situationNote}${playIntentNote}`,
                    },
                    ...llmMessages,
                ],
                temperature: 0.85,
                max_tokens: 380,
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

        // Fallback deterministik jika user jelas-jelas memberi perintah play/link Spotify namun AI lupa menyertakan "aksi"
        if (
            (isDirect || isActiveConvo || isBossEngaged) &&
            (!Array.isArray(decision.aksi) || decision.aksi.length === 0) &&
            hasMusicKeyword &&
            !/\b(jangan|gak usah|ga usah|gausah|gk usah|bukan|gak jadi|ga jadi|gajadi)\b/i.test(latestRawText)
        ) {
            const rawBody = latestRawText.trim();
            const spotifyHit = rawBody.match(SPOTIFY_URL_REGEX);
            const wantsGanti = /\b(ganti|tuker|tukar)\b/i.test(rawBody);

            if (spotifyHit) {
                decision.aksi = [{ tipe: "play_music", query: spotifyHit[0], ganti: wantsGanti }];
                console.log(`⚡ [#${channelLabel}] Fallback play Spotify dari pesan: ${spotifyHit[0]}`);
            } else {
                const cmdMatch = rawBody.match(
                    /\b(?:play|playkan|putar|putarkan|puter|puterin|putarin|setel|setelin)\s+(.+)/i
                );
                if (cmdMatch?.[1]) {
                    const cleanedQuery = cmdMatch[1]
                        .replace(/\b(lagu|musik|music|dong|deh|nih|ya|yak|aja|coba|plis|please|tolong|buruan|cepet|sekarang)\b/gi, " ")
                        .replace(/\b(gambot|mbot|mbol|mbil|gambol|gimbil|pambol|pakmbol)\b/gi, " ")
                        .replace(/\s+/g, " ")
                        .trim();
                    const isVagueOnly = /^(itu|ini|tadi|yang tadi|lagi|apa|ya)$/i.test(cleanedQuery);
                    if (cleanedQuery.length >= 3 && !isVagueOnly) {
                        decision.aksi = [{ tipe: "play_music", query: cleanedQuery, ganti: wantsGanti }];
                        console.log(`⚡ [#${channelLabel}] Fallback play lagu dari perintah langsung: "${cleanedQuery}"`);
                    }
                }
            }
        }

        const hasAction = Array.isArray(decision.aksi) && decision.aksi.length > 0;
        if (hasMusicKeyword && !hasAction) {
            console.log(`ℹ️ [#${channelLabel}] Pesan musik tanpa aksi dari AI. Raw: ${aiReplyRaw.slice(0, 220)}`);
        }

        // Jalankan aksi voice (boleh diminta anggota biasa saat ngobrol/manggil bot maupun Bos)
        if ((isDirect || isActiveConvo || isBossEngaged) && hasAction) {
            const latestUserId = items[items.length - 1]?.userId || null;
            executeVoiceActions(channel, decision.aksi, latestUserId, latestRawText)
                .then(async (voiceNotices) => {
                    for (const notice of voiceNotices) {
                        await channel.send(notice).catch(() => { });
                    }
                })
                .catch((err) => console.warn("⚠️ executeVoiceActions error:", err.message));
        }

        // Jalankan aksi khusus hanya jika datang dari Gambol  (Bos)
        if (isBossEngaged && Array.isArray(decision.aksi) && decision.aksi.length > 0) {
            const actionNotices = await executeBossActions(channel, decision.aksi);
            for (const notice of actionNotices) {
                await channel.send(notice).catch(() => { });
            }
        }

        // Kelola status obrolan / perintah diam dari Bos
        if (isBossEngaged && decision.perintahDiam) {
            activity.bossSilencedUntil = Date.now() + BOSS_SILENCE_DURATION_MS;
            activity.lastBossConvoAt = 0;
            console.log(`👑 [#${channelLabel}] Nurut perintah diam dari Gambol `);
        } else if (isBossEngaged && decision.balas) {
            activity.bossSilencedUntil = 0;
            activity.lastBossChatAt = 0;
            activity.lastBossConvoAt = Date.now();
        } else if (isBossConvo && !decision.balas) {
            // Bos sudah selesai ngobrol dengan bot / pindah ngobrol ke orang lain
            activity.lastBossConvoAt = 0;
            activity.lastBossChatAt = Date.now();
        }

        // Jika AI memutuskan untuk diam/mantau saja
        if (!decision.balas || decision.bubbles.length === 0) {
            console.log(`🤫 [#${channelLabel}] Memilih diam (mantau saja)`);
            return;
        }

        const { bubbles, kecepatan, replyRef } = decision;
        const latestHistoryMsgId =
            trimmedHistory[trimmedHistory.length - 1]?.msgId || null;
        let targetReplyMsgId = replyRef ? refMap.get(replyRef) || null : null;

        // Jangan pakai fitur native Reply Discord kalau targetnya persis pesan paling terakhir di channel (biar natural gak kelihatan bot)
        if (targetReplyMsgId && targetReplyMsgId === latestHistoryMsgId) {
            targetReplyMsgId = null;
        }
        const timing = getTimingProfile(kecepatan, isDirect || isBossEngaged);

        // Jeda baca/mikir sesuai keputusan kecepatan AI (cepat / sedang / lama), namun langsung eksekusi jika ada aksi perintah
        const thinkDelay = hasAction ? 0 : randomInt(timing.thinkMin, timing.thinkMax);
        console.log(
            `🧠 [#${channelLabel}] Keputusan: balas (${kecepatan}, ${bubbles.length} bubble${targetReplyMsgId ? `, reply ${replyRef}` : ""}), tunggu ~${Math.round(thinkDelay / 1000)}d`
        );
        if (thinkDelay > 0) {
            await sleep(thinkDelay);
        }
        if (isMuted) return;

        // Cek ulang sebelum kirim: kalau Gambol  tiba-tiba mulai chat dgn orang lain saat bot lagi mikir, batalkan!
        if (
            !isBossEngaged &&
            Date.now() - activity.lastBossChatAt < BOSS_ACTIVE_WINDOW_MS
        ) {
            console.log(`👑 [#${channelLabel}] Gambol  masuk chat — membatalkan balasan bot`);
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

            const typingDelay = hasAction
                ? 150
                : Math.min(
                    Math.max(
                        bubble.length * randomInt(timing.msPerCharMin, timing.msPerCharMax),
                        timing.typeMin
                    ),
                    timing.typeMax
                );
            if (!hasAction) {
                await channel.sendTyping().catch(() => { });
            }
            await sleep(typingDelay);

            if (isMuted) return;
            if (
                !isBossEngaged &&
                Date.now() - activity.lastBossChatAt < BOSS_ACTIVE_WINDOW_MS
            ) {
                console.log(`👑 [#${channelLabel}] Gambol  masuk chat — stop kirim sisa bubble`);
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
                await sleep(hasAction ? 150 : randomInt(timing.betweenMin, timing.betweenMax));
            }
        }

        activity.lastBotReplyAt = Date.now();
        if (isBossEngaged && !decision.perintahDiam) {
            activity.lastBossConvoAt = Date.now();
        }
        console.log(`✅ [#${channelLabel}] Pesan dikirim (${bubbles.length} bubble, ${kecepatan})`);
    } catch (err) {
        console.error("❌ Error:", err.message);
        if (err.response?.status) {
            console.error(`HTTP ${err.response.status}:`, err.response.data);
        }

        // Hanya beri tahu di channel kalau memang dipanggil langsung
        if (isDirect) {
            await channel.send("bentar yak, dc ku lagi nge-lag nih").catch(() => { });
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
    if (isBoss) {
        recordBossStyleSample(message.content).catch(() => { });
    }
    trackMemberMessage(message.author, message.member, message.content, true).catch(
        () => { }
    );
    let repliedToBot = false;
    let repliedToOtherHuman = false;

    const hasVoiceConn = Boolean(getVoiceConnection(message.guildId));
    const hasPlayIntent =
        PLAY_INTENT_REGEX.test(userInput) || SPOTIFY_URL_REGEX.test(userInput);
    const activeMusic = musicStates.get(message.guildId);

    // Fast-path instan untuk skip / stop lagu saat sedang memutar tanpa tunggu AI
    if (
        !isMuted &&
        hasVoiceConn &&
        activeMusic?.current &&
        userInput.length <= 45 &&
        !/\b(jangan|gak usah|ga usah|gausah|bukan)\b/i.test(userInput) &&
        isAllowedChannel(message.channel)
    ) {
        const isFastSkip = /\b(skip|next|lewati)\b/i.test(userInput) && !/\bplay|ganti\b/i.test(userInput);
        const isFastStop =
            /\b(stop|matiin|matikan|berhenti)\b/i.test(userInput) &&
            (/\b(lagu|lagunya|musik|musiknya)\b/i.test(userInput) ||
                BOT_NAME_REGEX.test(userInput) ||
                /^(stop|matiin|berhenti)$/i.test(userInput.trim()));

        if (isFastSkip || isFastStop) {
            const replyText = isFastSkip
                ? `⏭️ skip **${activeMusic.current.title}**`
                : "⏹️ oke lagunya kumatiin ya";
            if (isFastSkip) {
                skipCurrentTrack(message.guild);
            } else {
                stopGuildMusic(message.guildId);
            }
            console.log(`⚡ [#${message.channel?.name || message.channelId}] Fast-path ${isFastSkip ? "SKIP" : "STOP"} oleh ${message.author.tag}`);
            await message.channel.send(replyText).catch(() => { });
            try {
                const chHistory = await loadChannelHistory(message.channelId);
                const tStr = formatWibTime(message.createdTimestamp);
                chHistory.push({
                    role: "user",
                    content: `[${tStr}] ${isBoss ? "[BOS / Gambol ] " : ""}${authorName}: ${userInput}`,
                    msgId: message.id,
                    userId: message.author.id,
                });
                chHistory.push({ role: "assistant", content: replyText });
                await saveChannelHistory(message.channelId, chHistory);
            } catch { }
            return;
        }
    }

    let isDirect =
        message.mentions.has(client.user) ||
        (isBoss ? BOSS_CALL_BOT_REGEX.test(userInput) : BOT_NAME_REGEX.test(userInput)) ||
        (hasPlayIntent && hasVoiceConn);

    const timeStr = formatWibTime(message.createdTimestamp);
    const bossTag = isBoss ? "[BOS / Gambol ] " : "";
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
            } else if (!repliedMsg.author.bot) {
                repliedToOtherHuman = true;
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

    const activity = getChannelActivity(message.channelId);
    const now = Date.now();

    const isBossCommand =
        isBoss &&
        (message.mentions.has(client.user) ||
            repliedToBot ||
            BOSS_CALL_BOT_REGEX.test(userInput) ||
            (hasPlayIntent && hasVoiceConn));

    // Jika Bos sedang dalam obrolan aktif bareng bot (dan tidak sedang reply orang lain / tidak sedang mode diam Bos)
    const isBossConvo =
        isBoss &&
        !isBossCommand &&
        !repliedToOtherHuman &&
        now >= activity.bossSilencedUntil &&
        now - activity.lastBossConvoAt < BOSS_CONVO_WINDOW_MS;

    console.log(
        `📨 [#${message.channel?.name || message.channelId}] ${isBoss ? "[BOS] " : ""}${message.author.tag}: ${userInput}`
    );

    // Jika Gambol  sedang chat dengan orang lain (tidak manggil bot & tidak lagi ngobrol bareng bot), bot mundur
    if (isBoss && !isBossCommand && !isBossConvo) {
        activity.lastBossChatAt = now;
        activity.lastBossConvoAt = 0;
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
                        userId: prev.userId,
                    });
                }
            }
            channelHistory.push({
                role: "user",
                content: formattedInput,
                msgId: message.id,
                userId: message.author.id,
            });
            await saveChannelHistory(message.channelId, channelHistory);
        } catch (err) {
            console.warn("⚠️ Gagal simpan history saat Bos chat:", err.message);
        }
        console.log(`👑 [#${message.channel?.name || message.channelId}] Gambol  aktif chat — bot mundur`);
        return;
    }

    // Gabungkan pesan beruntun & tunggu jeda pantau sebelum memutuskan membalas
    const imageUrls = extractImageUrlsFromMessage(message);
    const needsEmbedRefresh =
        GIF_LINK_REGEX.test(message.content || "") && imageUrls.length === 0;
    const bufferedItem = {
        content: formattedInput,
        rawText: userInput,
        msgId: message.id,
        userId: message.author.id,
        imageUrls,
        needsEmbedRefresh,
    };
    const existing = pendingBuffers.get(message.channelId);
    if (existing) {
        clearTimeout(existing.timer);
        existing.items.push(bufferedItem);
        existing.isDirect = existing.isDirect || isDirect;
        existing.isBossCommand = existing.isBossCommand || isBossCommand;
        existing.isBossConvo = existing.isBossConvo || isBossConvo;
        existing.hasPlayIntent = existing.hasPlayIntent || hasPlayIntent;
        const delay = existing.hasPlayIntent
            ? 250
            : existing.isBossCommand || existing.isBossConvo
                ? 1500
                : existing.isDirect
                    ? DIRECT_DEBOUNCE_MS
                    : OBSERVE_DEBOUNCE_MS;
        existing.timer = setTimeout(
            () => processBufferedMessages(message.channelId),
            delay
        );
    } else {
        const delay = hasPlayIntent
            ? 250
            : isBossCommand || isBossConvo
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
            isBossConvo,
            hasPlayIntent,
            firstMessageId: message.id,
            timer,
        });
    }
});

client.login(process.env.DISCORD_TOKEN);