const http = require('http');
const fs = require('fs');
const path = require('path');
const {
    Client,
    GatewayIntentBits,
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    PermissionsBitField,
    AuditLogEvent,
    MessageFlags,
    SlashCommandBuilder,
    REST,
    Routes
} = require('discord.js');
const {
    joinVoiceChannel,
    getVoiceConnection,
    VoiceConnectionStatus,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    NoSubscriberBehavior
} = require('@discordjs/voice');

const ytdl = require('@distube/ytdl-core');
const ytSearch = require('yt-search');
const ffmpegPath = require('ffmpeg-static');
if (ffmpegPath && !process.env.FFMPEG_PATH) {
    process.env.FFMPEG_PATH = ffmpegPath;
}

const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Flawless bot aktif!');
}).listen(PORT, () => {
    console.log(`🌐 Web sunucusu aktif (${PORT}).`);
});

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildPresences
    ]
});

const CONFIG = {
    PREFIX: '!',
    BASLIK_ON_EKI: 'Flawless',
    SES_KANALI_ID: '1566865491614634012',
    SES_KONTROL_ARALIGI_MS: 15000,
    AKTIFLIK_KANALI_ID: '1585179401476116501',
    AKTIFLIK_SAAT: 20,
    AKTIFLIK_DAKIKA: 0,
    TIMEZONE: 'Europe/Istanbul',
    WHITELIST_KULLANICILAR: [],
    KLAN_ROLLERI: [
        '1580659480796987533',
        '1580281963841847469',
        '1580292507378389064',
        '1580281968363442387'
    ],
    YEDEKROL_KAYNAK_ROLLERI: [
        '1580281968363442387',
        '1580281963841847469'
    ],
    YEDEKROL_HEDEF_ROLLERI: [
        '1580292507378389064',
        '1580659480796987533'
    ],
    ROL_VERME_GECIKME_MS: 300,
    KLAN_DM_GECIKME_MS: 450,
    TOPLU_DM_GECIKME_MS: 1200,
    SES_VERI_DOSYASI: path.join(__dirname, 'data', 'ses_aktiflik.json'),
    SUNUCU_YEDEK_DOSYASI: path.join(__dirname, 'data', 'sunucu_yedek.json'),
    WHITELIST_DOSYASI: path.join(__dirname, 'data', 'whitelist.json'),
    SES_KAYIT_ARALIGI_MS: 30000,
    SUNUCU_YEDEK_ARALIGI_MS: 300000,
    SES_SAYFA_BOYUTU: 10,
    SOHBET_KANALLARI: [
        '1537497257270714408',
        '1537503866625593344',
        '1537503810191368304',
        '1527079996454076530',
        '1566796559297806507'
    ],
    SOHBET_COOLDOWN_MS: 2500,
    SOHBET_HAFIZA_LIMITI: 6
};

let hazirOldu = false;
let slashKaydedildi = false;
let sonOtomatikAktiflikTarihi = '';

let sesVerisi = {};
let sunucuYedegi = {};
let whitelistVerisi = {};
const aktifSesOturumlari = new Map();
const sesPanelOturumlari = new Map();
const geriYuklemeKilidi = new Set();
const sesBaglantiKilidi = new Set();
const muzikKuyruklari = new Map();
const sohbetHafizasi = new Map();
const kanalSonYanitZamani = new Map();

const SLASH_KOMUTLARI = [
    new SlashCommandBuilder()
        .setName('oynat')
        .setDescription('Ses kanalında müzik oynatır veya sıraya ekler.')
        .addStringOption(opt =>
            opt
                .setName('muzik')
                .setDescription('Şarkı adı veya YouTube bağlantısı')
                .setRequired(true)
        ),
    new SlashCommandBuilder()
        .setName('durdur')
        .setDescription('Çalan müziği durdurur ve sırayı temizler.'),
    new SlashCommandBuilder()
        .setName('atla')
        .setDescription('Sıradaki şarkıya geçer.'),
    new SlashCommandBuilder()
        .setName('sira')
        .setDescription('Müzik sırasını gösterir.')
].map(cmd => cmd.toJSON());

async function slashKomutlariniKaydet() {
    if (slashKaydedildi || !client.user) return;
    const token = process.env.DISCORD_TOKEN || process.env.BOT_TOKEN;
    if (!token) return;

    try {
        const rest = new REST({ version: '10' }).setToken(token);
        await rest.put(Routes.applicationCommands(client.user.id), { body: SLASH_KOMUTLARI });
        slashKaydedildi = true;
        console.log('🎵 Slash müzik komutları kaydedildi (/oynat, /durdur, /atla, /sira).');
    } catch (err) {
        console.error('❌ Slash komutları kaydedilemedi:', err.message);
    }
}

function bekle(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function jsonGuvenliKaydet(dosyaYolu, veri) {
    const dir = path.dirname(dosyaYolu);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    const geciciDosya = `${dosyaYolu}.tmp`;
    fs.writeFileSync(geciciDosya, JSON.stringify(veri, null, 2), 'utf8');
    fs.renameSync(geciciDosya, dosyaYolu);
}

function whitelistYukle() {
    try {
        if (fs.existsSync(CONFIG.WHITELIST_DOSYASI)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG.WHITELIST_DOSYASI, 'utf8'));
            if (parsed && typeof parsed === 'object') whitelistVerisi = parsed;
        }
    } catch (err) {
        console.error('❌ Whitelist yüklenemedi:', err.message);
        whitelistVerisi = {};
    }
}

function whitelistKaydet() {
    try {
        jsonGuvenliKaydet(CONFIG.WHITELIST_DOSYASI, whitelistVerisi);
    } catch (err) {
        console.error('❌ Whitelist kaydedilemedi:', err.message);
    }
}

function whitelistListesi(guildId) {
    const kayitli = Array.isArray(whitelistVerisi[guildId]) ? whitelistVerisi[guildId] : [];
    return Array.from(new Set([...CONFIG.WHITELIST_KULLANICILAR, ...kayitli]));
}

function whitelistteMi(guildId, userId) {
    if (!userId) return false;
    return whitelistListesi(guildId).includes(userId);
}

async function silenKullaniciyiBul(guild, auditType, targetId) {
    try {
        const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
        if (me && !me.permissions.has(PermissionsBitField.Flags.ViewAuditLog)) {
            return null;
        }

        await bekle(800);
        const logs = await guild.fetchAuditLogs({
            type: auditType,
            limit: 6
        });

        const simdi = Date.now();
        const eslesen = logs.entries.find(entry => {
            const zamanUygun = simdi - entry.createdTimestamp < 15000;
            const hedefUygun = !entry.targetId || entry.targetId === targetId;
            return zamanUygun && hedefUygun;
        });

        return eslesen?.executor || null;
    } catch (err) {
        console.error('❌ Audit log okunamadı:', err.message);
        return null;
    }
}

function sesVerisiniYukle() {
    try {
        if (fs.existsSync(CONFIG.SES_VERI_DOSYASI)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG.SES_VERI_DOSYASI, 'utf8'));
            if (parsed && typeof parsed === 'object') sesVerisi = parsed;
        }
    } catch (err) {
        console.error('❌ Ses verisi yüklenemedi:', err.message);
        sesVerisi = {};
    }
}

function sesVerisiniKaydet() {
    try {
        jsonGuvenliKaydet(CONFIG.SES_VERI_DOSYASI, sesVerisi);
    } catch (err) {
        console.error('❌ Ses verisi kaydedilemedi:', err.message);
    }
}

function sunucuYedeginiYukle() {
    try {
        if (fs.existsSync(CONFIG.SUNUCU_YEDEK_DOSYASI)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG.SUNUCU_YEDEK_DOSYASI, 'utf8'));
            if (parsed && typeof parsed === 'object') sunucuYedegi = parsed;
        }
    } catch (err) {
        console.error('❌ Sunucu yedeği yüklenemedi:', err.message);
        sunucuYedegi = {};
    }
}

function sunucuYedeginiKaydet() {
    try {
        jsonGuvenliKaydet(CONFIG.SUNUCU_YEDEK_DOSYASI, sunucuYedegi);
    } catch (err) {
        console.error('❌ Sunucu yedeği kaydedilemedi:', err.message);
    }
}

function kanalKaydiOlustur(ch) {
    return {
        name: ch.name,
        type: ch.type,
        parentId: ch.parentId || null,
        position: ch.position ?? 0,
        topic: ch.topic || null,
        nsfw: Boolean(ch.nsfw),
        rateLimitPerUser: ch.rateLimitPerUser || 0,
        bitrate: ch.bitrate,
        userLimit: ch.userLimit,
        overwrites: ch.permissionOverwrites?.cache
            ? ch.permissionOverwrites.cache.map(ow => ({
                  id: ow.id,
                  type: ow.type,
                  allow: ow.allow.bitfield.toString(),
                  deny: ow.deny.bitfield.toString()
              }))
            : []
    };
}

function rolKaydiOlustur(role, mevcutUyeler = []) {
    return {
        name: role.name,
        color: role.color,
        hoist: role.hoist,
        position: role.position,
        permissions: role.permissions.bitfield.toString(),
        mentionable: role.mentionable,
        members: mevcutUyeler
    };
}

async function sunucuyuYedekle(guild) {
    try {
        await guild.members.fetch().catch(() => {});

        const kanallar = {};
        for (const [, ch] of guild.channels.cache) {
            kanallar[ch.id] = kanalKaydiOlustur(ch);
        }

        const roller = {};
        for (const [, role] of guild.roles.cache) {
            if (role.id === guild.id || role.managed) continue;
            roller[role.id] = rolKaydiOlustur(
                role,
                role.members.filter(m => !m.user.bot).map(m => m.id)
            );
        }

        sunucuYedegi[guild.id] = {
            kanallar,
            roller,
            updatedAt: Date.now()
        };
        sunucuYedeginiKaydet();
    } catch (err) {
        console.error('❌ Sunucu yedeği alınırken hata:', err.message);
    }
}

function trZamanBilgisi(date = new Date()) {
    const parts = new Intl.DateTimeFormat('tr-TR', {
        timeZone: CONFIG.TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).formatToParts(date);

    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return {
        gun: map.day,
        ay: map.month,
        yil: map.year,
        saat: Number(map.hour),
        dakika: Number(map.minute),
        saatDakika: `${map.hour}:${map.minute}`,
        tarihNoktali: `${map.day}.${map.month}.${map.year}`,
        tarihAnahtar: `${map.year}-${map.month}-${map.day}`
    };
}

function kFormatla(sayi) {
    if (sayi >= 1000) {
        return `${(sayi / 1000).toFixed(1)}K`;
    }
    return String(sayi);
}

async function aktiflikEmbedOlustur(guild) {
    await guild.members.fetch().catch(() => {});

    const sesSayisi = guild.voiceStates.cache.filter(vs => vs.channelId && !vs.member?.user?.bot).size;

    const onlineSayisi = guild.members.cache.filter(m => {
        if (m.user.bot) return false;
        const status = m.presence?.status;
        return status === 'online' || status === 'idle' || status === 'dnd';
    }).size;

    const toplamUye = guild.memberCount || guild.members.cache.size;
    const zaman = trZamanBilgisi();
    const baslik = `${CONFIG.BASLIK_ON_EKI} #${kFormatla(toplamUye)} aktiflik #rapor`;

    return new EmbedBuilder()
        .setColor('#2B2D31')
        .setAuthor({
            name: baslik,
            iconURL: guild.iconURL({ extension: 'png', size: 128 }) || undefined
        })
        .addFields(
            { name: '🔊', value: `**${sesSayisi}**`, inline: true },
            { name: '🟢', value: `**${onlineSayisi}**`, inline: true },
            { name: '⚪', value: `**${toplamUye}**`, inline: true },
            { name: '🕒', value: zaman.saatDakika, inline: true },
            { name: '🕒', value: zaman.saatDakika, inline: true },
            { name: '🕒', value: zaman.saatDakika, inline: true }
        )
        .setFooter({ text: zaman.tarihNoktali });
}

async function aktiflikGonder(guild, hedefKanalId = CONFIG.AKTIFLIK_KANALI_ID) {
    const channel =
        guild.channels.cache.get(hedefKanalId) ||
        await guild.channels.fetch(hedefKanalId).catch(() => null);

    if (!channel || channel.type !== ChannelType.GuildText) {
        return { ok: false, reason: `Kanal bulunamadı veya metin kanalı değil: \`${hedefKanalId}\`` };
    }

    const embed = await aktiflikEmbedOlustur(guild);
    await channel.send({ embeds: [embed] });
    return { ok: true, channel };
}

function otomatikAktiflikZamanlayiciBaslat() {
    setInterval(async () => {
        const zaman = trZamanBilgisi();
        if (
            zaman.saat === CONFIG.AKTIFLIK_SAAT &&
            zaman.dakika === CONFIG.AKTIFLIK_DAKIKA &&
            sonOtomatikAktiflikTarihi !== zaman.tarihAnahtar
        ) {
            sonOtomatikAktiflikTarihi = zaman.tarihAnahtar;

            for (const [, guild] of client.guilds.cache) {
                const sonuc = await aktiflikGonder(guild, CONFIG.AKTIFLIK_KANALI_ID).catch(err => ({
                    ok: false,
                    reason: err.message
                }));
                if (!sonuc.ok) {
                    console.error(`❌ Otomatik aktiflik gönderilemedi (${guild.name}):`, sonuc.reason);
                } else {
                    console.log(`📊 20:00 aktiflik raporu gönderildi: ${guild.name} -> #${sonuc.channel.name}`);
                }
            }
        }
    }, 20000);
}

function kullaniciSesEkle(guildId, userId, ms) {
    if (!ms || ms <= 0) return;
    if (!sesVerisi[guildId]) sesVerisi[guildId] = {};
    sesVerisi[guildId][userId] = (sesVerisi[guildId][userId] || 0) + ms;
}

function oturumuKapatVeEkle(guildId, userId, simdi = Date.now()) {
    const key = `${guildId}:${userId}`;
    const baslangic = aktifSesOturumlari.get(key);
    if (baslangic) {
        const fark = simdi - baslangic;
        if (fark > 0) {
            kullaniciSesEkle(guildId, userId, fark);
        }
        aktifSesOturumlari.delete(key);
    }
}

function aktifOturumlariFlushEt(kaydet = true) {
    const simdi = Date.now();
    for (const [key, baslangic] of aktifSesOturumlari.entries()) {
        const [guildId, userId] = key.split(':');
        const fark = simdi - baslangic;
        if (fark > 0) {
            kullaniciSesEkle(guildId, userId, fark);
            aktifSesOturumlari.set(key, simdi);
        }
    }
    if (kaydet) sesVerisiniKaydet();
}

function kullaniciToplamSesMs(guildId, userId) {
    const kayitli = sesVerisi[guildId]?.[userId] || 0;
    const baslangic = aktifSesOturumlari.get(`${guildId}:${userId}`);
    const anlik = baslangic ? Math.max(0, Date.now() - baslangic) : 0;
    return kayitli + anlik;
}

function sureFormatla(ms) {
    const toplamSaniye = Math.floor(Math.max(0, ms) / 1000);
    const gun = Math.floor(toplamSaniye / 86400);
    const saat = Math.floor((toplamSaniye % 86400) / 3600);
    const dakika = Math.floor((toplamSaniye % 3600) / 60);
    const saniye = toplamSaniye % 60;

    if (gun > 0) return `${gun}g ${saat}s`;
    if (saat > 0) return `${saat}s ${dakika}dk`;
    if (dakika > 0) return `${dakika}dk ${saniye}sn`;
    return
