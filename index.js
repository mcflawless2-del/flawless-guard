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
    entersState,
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
const kanalSonBotYaniti = new Map();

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
    return `${saniye}sn`;
}

function sunucuSesSiralamasi(guild) {
    const guildId = guild.id;
    const tumUserIdler = new Set([
        ...Object.keys(sesVerisi[guildId] || {}),
        ...Array.from(aktifSesOturumlari.keys())
            .filter(k => k.startsWith(`${guildId}:`))
            .map(k => k.split(':')[1])
    ]);

    const liste = [];
    for (const userId of tumUserIdler) {
        const member = guild.members.cache.get(userId);
        if (member?.user?.bot) continue;

        const ms = kullaniciToplamSesMs(guildId, userId);
        if (ms <= 0) continue;

        const ad = member?.displayName || member?.user?.username || `Kullanıcı (${userId})`;
        liste.push({ userId, ad, ms });
    }

    liste.sort((a, b) => b.ms - a.ms);
    return liste;
}

function sesSiralamaMesajPaketi(guild, requesterId, page = 0, mode = 'embed') {
    const liste = sunucuSesSiralamasi(guild);
    const toplamMs = liste.reduce((acc, item) => acc + item.ms, 0);
    const kullaniciMs = kullaniciToplamSesMs(guild.id, requesterId);

    const sayfaBoyutu = CONFIG.SES_SAYFA_BOYUTU;
    const toplamSayfa = Math.max(1, Math.ceil(liste.length / sayfaBoyutu));
    const guvenliSayfa = Math.max(0, Math.min(page, toplamSayfa - 1));
    const baslangicIdx = guvenliSayfa * sayfaBoyutu;
    const sayfaKayitlari = liste.slice(baslangicIdx, baslangicIdx + sayfaBoyutu);
    const kalanKisi = Math.max(0, liste.length - (baslangicIdx + sayfaKayitlari.length));
    const ekSatir = kalanKisi > 0 ? `\n*+${kalanKisi} kişi daha*` : '';

    const ozetSatirlari =
        `🔊 Ses aktiviten: **${sureFormatla(kullaniciMs)}**\n` +
        `🏠 Sunucu toplamı: **${sureFormatla(toplamMs)}**`;

    const satirlar = sayfaKayitlari.length
        ? sayfaKayitlari.map((item, i) => {
              const sira = String(baslangicIdx + i + 1).padStart(2, '0');
              return `\`${sira}\` **${item.ad}** — \`${sureFormatla(item.ms)}\``;
          })
        : ['Henüz kayıtlı ses aktifliği bulunmuyor.'];

    const butonSatiri = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`ses_geri_${requesterId}`)
            .setLabel('Geri')
            .setEmoji('⬅️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(guvenliSayfa === 0),
        new ButtonBuilder()
            .setCustomId(`ses_sayfa_${requesterId}`)
            .setLabel(`Sayfa ${guvenliSayfa + 1}/${toplamSayfa}`)
            .setStyle(ButtonStyle.Primary)
            .setDisabled(true),
        new ButtonBuilder()
            .setCustomId(`ses_ileri_${requesterId}`)
            .setLabel('İleri')
            .setEmoji('➡️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(guvenliSayfa >= toplamSayfa - 1),
        new ButtonBuilder()
            .setCustomId(`ses_mod_${requesterId}`)
            .setLabel(mode === 'embed' ? 'Metin Olarak Görüntüle' : 'Tablo Olarak Görüntüle')
            .setEmoji('📝')
            .setStyle(ButtonStyle.Secondary)
    );

    const secenekler = sayfaKayitlari.map((item, i) => ({
        label: `${baslangicIdx + i + 1}. ${item.ad}`.slice(0, 100),
        description: `Aktiflik: ${sureFormatla(item.ms)}`,
        value: item.userId
    }));

    if (mode === 'embed') {
        const embed = new EmbedBuilder()
            .setColor('#2B2D31')
            .setTitle('📊 Ses Sıralaması')
            .setDescription(`${ozetSatirlari}\n\n${satirlar.join('\n')}${ekSatir}`)
            .setFooter({ text: `${CONFIG.BASLIK_ON_EKI} • Tüm zamanlar (Restart'ta sıfırlanmaz)` })
            .setTimestamp();

        const components = [];
        if (secenekler.length) {
            components.push(
                new ActionRowBuilder().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId(`ses_sec_${requesterId}`)
                        .setPlaceholder('Ses İstatistikleri (Kişi seç)')
                        .addOptions(secenekler)
                )
            );
        }
        components.push(butonSatiri);

        return { embeds: [embed], components };
    }

    const metinTablo =
        `📊 **Ses Sıralaması (Metin Görünümü)**\n${ozetSatirlari}\n\n` +
        '```\n' +
        'SIRA | KULLANICI             | SÜRE\n' +
        '-----+----------------------+-----------\n' +
        (sayfaKayitlari.length
            ? sayfaKayitlari
                  .map((item, i) => {
                      const sira = String(baslangicIdx + i + 1).padStart(4, ' ');
                      const ad = item.ad.slice(0, 20).padEnd(20, ' ');
                      const sure = sureFormatla(item.ms).padEnd(11, ' ');
                      return `${sira} | ${ad} | ${sure}`;
                  })
                  .join('\n')
            : 'Kayıt yok') +
        '\n```' +
        ekSatir;

    return {
        content: metinTablo,
        embeds: [],
        components: [butonSatiri]
    };
}

async function yedekRolDagıt(guild, hedefUyeler, hedefRolIdListesi) {
    const botUye = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const verilebilirRoller = [];

    for (const rolId of hedefRolIdListesi) {
        const rol =
            guild.roles.cache.get(rolId) ||
            await guild.roles.fetch(rolId).catch(() => null);

        if (!rol) {
            return `❌ Hedef rol (${rolId}) bulunamadı. İşlem tamamlandı`;
        }

        if (botUye && rol.position >= botUye.roles.highest.position) {
            return `❌ Hedef rol (${rol.name}) bot rolünün üzerinde veya aynı sırada olduğu için verilemedi. İşlem tamamlandı`;
        }

        verilebilirRoller.push(rol);
    }

    let verilen = 0;
    let hata = 0;

    for (const [, member] of hedefUyeler) {
        const eklenecekler = verilebilirRoller.filter(rol => !member.roles.cache.has(rol.id));
        if (eklenecekler.length > 0) {
            try {
                await member.roles.add(eklenecekler, 'Flawless !yedekrol komutu');
                verilen += eklenecekler.length;
            } catch (err) {
                hata += eklenecekler.length;
                console.error(`❌ Rol verilemedi (${member.user.tag}):`, err.message);
            }
        }
        await bekle(CONFIG.ROL_VERME_GECIKME_MS);
    }

    if (hata > 0 && verilen === 0) {
        return '❌ Rol verilemedi (Bot yetkisi veya rol sırasını kontrol et). İşlem tamamlandı';
    }

    return 'İşlem tamamlandı';
}

async function seseBaglan(guild, kanalId = CONFIG.SES_KANALI_ID) {
    if (!guild || sesBaglantiKilidi.has(guild.id)) return null;
    sesBaglantiKilidi.add(guild.id);

    try {
        const channel =
            guild.channels.cache.get(kanalId) ||
            await guild.channels.fetch(kanalId).catch(() => null);

        if (!channel || channel.type !== ChannelType.GuildVoice) {
            console.log('⚠️ Ses kanalı bulunamadı veya ses kanalı değil.');
            return null;
        }

        const mevcutBaglanti = getVoiceConnection(guild.id);
        const botKanaldaMi = guild.members.me?.voice?.channelId === channel.id;

        if (mevcutBaglanti && botKanaldaMi && mevcutBaglanti.state.status === VoiceConnectionStatus.Ready) {
            return mevcutBaglanti;
        }

        if (mevcutBaglanti && mevcutBaglanti.state.status !== VoiceConnectionStatus.Destroyed) {
            try {
                mevcutBaglanti.destroy();
            } catch {}
        }

        const selfMute = channel.id === CONFIG.SES_KANALI_ID;

        const connection = joinVoiceChannel({
            channelId: channel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfMute,
            selfDeaf: false
        });

        connection.on('error', (err) => {
            console.error('❌ VoiceConnection hatası:', err.message);
        });

        connection.on('stateChange', (_oldState, newState) => {
            if (newState.status === VoiceConnectionStatus.Destroyed) {
                setTimeout(() => seseBaglan(guild, kanalId), 3000);
            }
        });

        await entersState(connection, VoiceConnectionStatus.Ready, 15000);
        return connection;
    } catch (err) {
        console.error('❌ Ses kanalına bağlanırken hata:', err.message);
        const mevcut = getVoiceConnection(guild.id);
        if (mevcut && mevcut.state.status !== VoiceConnectionStatus.Destroyed) {
            try {
                mevcut.destroy();
            } catch {}
        }
        return null;
    } finally {
        sesBaglantiKilidi.delete(guild.id);
    }
}

function muzikDurumuGetir(guildId) {
    if (!muzikKuyruklari.has(guildId)) {
        const player = createAudioPlayer({
            behaviors: {
                noSubscriber: NoSubscriberBehavior.Pause
            }
        });

        const durum = {
            songs: [],
            current: null,
            player,
            textChannelId: null,
            playing: false
        };

        player.on(AudioPlayerStatus.Idle, () => {
            const nextSong = durum.songs.shift();
            if (nextSong) {
                muzikCal(guildId, nextSong).catch(() => {});
            } else {
                durum.current = null;
                durum.playing = false;
            }
        });

        player.on('error', (err) => {
            console.error('❌ Müzik oynatıcı hatası:', err.message);
            const nextSong = durum.songs.shift();
            if (nextSong) {
                muzikCal(guildId, nextSong).catch(() => {});
            } else {
                durum.current = null;
                durum.playing = false;
            }
        });

        muzikKuyruklari.set(guildId, durum);
    }
    return muzikKuyruklari.get(guildId);
}

async function muzikAra(query) {
    const temiz = query.trim();

    if (ytdl.validateURL(temiz)) {
        const info = await ytdl.getInfo(temiz);
        const saniye = Number(info.videoDetails.lengthSeconds || 0);
        const dk = Math.floor(saniye / 60);
        const sn = String(saniye % 60).padStart(2, '0');
        return {
            title: info.videoDetails.title || temiz,
            url: info.videoDetails.video_url || temiz,
            duration: saniye ? `${dk}:${sn}` : 'Bilinmiyor'
        };
    }

    const arama = await ytSearch(temiz);
    const video = arama?.videos?.[0];
    if (!video) return null;

    return {
        title: video.title || temiz,
        url: video.url,
        duration: video.timestamp || 'Bilinmiyor'
    };
}

async function muzikCal(guildId, song) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;

    const durum = muzikDurumuGetir(guildId);
    const connection = getVoiceConnection(guildId);
    if (!connection) return;

    const stream = ytdl(song.url, {
        filter: 'audioonly',
        quality: 'highestaudio',
        highWaterMark: 1 << 25
    });

    stream.on('error', (err) => {
        console.error('❌ ytdl akış hatası:', err.message);
    });

    const resource = createAudioResource(stream);

    durum.current = song;
    durum.playing = true;
    connection.subscribe(durum.player);
    durum.player.play(resource);
}

async function muzikOynatIstegi(guild, member, textChannelId, query) {
    const voiceChannel = member?.voice?.channel;
    if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
        return '❌ Müzik çalmak için önce bir ses kanalına gir.';
    }

    const song = await muzikAra(query).catch((err) => {
        console.error('❌ Müzik arama hatası:', err.message);
        return null;
    });
    if (!song) {
        return `❌ **${query}** için sonuç bulunamadı.`;
    }

    const connection = await seseBaglan(guild, voiceChannel.id);
    if (!connection) {
        return '❌ Ses kanalına bağlanılamadı.';
    }

    const durum = muzikDurumuGetir(guild.id);
    durum.textChannelId = textChannelId;

    if (!durum.playing && !durum.current) {
        await muzikCal(guild.id, song);
        return `🎶 Çalıyor: **${song.title}** (\`${song.duration}\`)`;
    }

    durum.songs.push(song);
    return `➕ Sıraya eklendi: **${song.title}** (\`${song.duration}\`) — Sıra: **${durum.songs.length}**`;
}

function muzikDurdurIstegi(guildId) {
    const durum = muzikDurumuGetir(guildId);
    durum.songs = [];
    durum.current = null;
    durum.playing = false;
    durum.player.stop(true);
    return '⏹️ Müzik durduruldu ve sıra temizlendi.';
}

function muzikAtlaIstegi(guildId) {
    const durum = muzikDurumuGetir(guildId);
    if (!durum.current && durum.songs.length === 0) {
        return '⚠️ Şu anda çalan veya sırada bekleyen şarkı yok.';
    }
    durum.player.stop(true);
    return '⏭️ Şarkı atlandı.';
}

function muzikSiraMesaji(guildId) {
    const durum = muzikDurumuGetir(guildId);
    if (!durum.current && durum.songs.length === 0) {
        return '📭 Müzik sırası şu anda boş.';
    }

    const satirlar = [];
    if (durum.current) {
        satirlar.push(`🎶 **Çalan:** ${durum.current.title} (\`${durum.current.duration}\`)`);
    }
    if (durum.songs.length > 0) {
        satirlar.push(
            durum.songs
                .slice(0, 10)
                .map((s, idx) => `\`${idx + 1}.\` ${s.title} (\`${s.duration}\`)`)
                .join('\n')
        );
    }
    return satirlar.join('\n\n');
}

function benzersizSec(liste, channelId) {
    const son = kanalSonBotYaniti.get(channelId);
    const adaylar = liste.filter(item => item !== son);
    const secilen = (adaylar.length ? adaylar : liste)[
        Math.floor(Math.random() * (adaylar.length ? adaylar.length : liste.length))
    ];
    kanalSonBotYaniti.set(channelId, secilen);
    return secilen;
}

function selamYanitiBul(icerik, channelId) {
    const t = icerik.toLowerCase().trim();
    if (/^(sa|s\.a|selam|selamun aleykum|aleyküm selam|slm)\b/.test(t)) {
        return benzersizSec([
            'Aleyküm selam, hoş geldin! Nasılsın?',
            'Aleyküm selam dostum, ne var ne yok?',
            'Aleyküm selam, bugün neler dönüyor?'
        ], channelId);
    }
    if (/^(hg|hoş geldin|hoşgeldin)\b/.test(t)) {
        return benzersizSec([
            'Hoş bulduk! Rahatına bak, sohbet nasıl gidiyor?',
            'Hoş geldin, sesler de chat de hareketli.'
        ], channelId);
    }
    if (/(nasılsın|nbr|ne haber|napıyorsun)/.test(t)) {
        return benzersizSec([
            'İyiyim sağ olasın, sunucuyu ve sesleri takip ediyorum. Sen nasılsın?',
            'İdare eder, buralardayım. Sende ne var ne yok?'
        ], channelId);
    }
    if (/(günaydın)/.test(t)) {
        return benzersizSec([
            'Günaydın! Güzel ve akıcı bir gün olsun.',
            'Günaydın, kahveler hazırsa başlayalım.'
        ], channelId);
    }
    if (/(iyi geceler|bb|görüşürüz)/.test(t)) {
        return benzersizSec([
            'İyi geceler, sonra görüşürüz!',
            'İyi geceler, kendine iyi bak.'
        ], channelId);
    }
    return null;
}

function kuralTabanliSohbet(icerik, yazarAdi, channelId) {
    const t = icerik.toLowerCase().trim();

    if (/^(güzel|iyi|süper|harika|efsane|ok|okey|tamam|tm|eyw|eyvallah|sağol|tmm)\b/.test(t)) {
        return benzersizSec([
            `Aynen ${yazarAdi}, gayet iyi duruyor.`,
            'Katılıyorum, böyle devam.',
            'Tamamdır, aklımızda.'
        ], channelId);
    }

    if (t.endsWith('?')) {
        return benzersizSec([
            `Güzel soru ${yazarAdi}, bence duruma göre değişir; senin aklındaki plan ne?`,
            'Net bir şey demek zor ama denemeden belli olmaz.'
        ], channelId);
    }

    if (/(ekip|alım|clan|klan|siege|gear)/.test(t)) {
        return benzersizSec([
            'Ekip ve gear muhabbeti açıldıysa detayları kaçırmayın, aktif olanlar ses kanalında toplanıyor.',
            'Siege öncesi gearları toparlamak lazım, hazır mısınız?'
        ], channelId);
    }

    if (/(müzik|şarkı|çal)/.test(t)) {
        return benzersizSec([
            'Ses kanalındaysan `/oynat` ile istediğin parçayı sıraya alabilirsin.',
            'Aç bir parça `/oynat` ile, ortam hareketlensin.'
        ], channelId);
    }

    return benzersizSec([
        `Anladım ${yazarAdi}, devamı nasıl sence?`,
        'Bunu bir kenara yazdım, başka ne var?',
        'Sohbet akıyor, sıradaki konu ne?'
    ], channelId);
}

async function aiSohbetYaniti(channelId, yazarAdi, icerik) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || typeof fetch !== 'function') return null;

    const gecmis = sohbetHafizasi.get(channelId) || [];
    const promptGecmisi = gecmis
        .map(m => `${m.name}: ${m.text}`)
        .join('\n');

    const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [{
                        text: 'Sen Flawless Discord sunucusunda doğal, kısa ve mantıklı Türkçe sohbet eden bir ekip üyesisin. Spam yapma, robotik konuşma, 1-2 cümleyi geçme.'
                    }]
                },
                contents: [{
                    role: 'user',
                    parts: [{
                        text: `Son mesajlar:\n${promptGecmisi}\n\nŞimdi ${yazarAdi} şunu yazdı: "${icerik}"\nMantıklı bir karşılık ver.`
                    }]
                }]
            })
        }
    );

    if (!res.ok) return null;
    const data = await res.json();
    const metin = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!metin) return null;
    const kirpilmis = metin.slice(0, 400);
    kanalSonBotYaniti.set(channelId, kirpilmis);
    return kirpilmis;
}

function sesWatchdogBaslat() {
    setInterval(() => {
        for (const [, guild] of client.guilds.cache) {
            const durum = muzikKuyruklari.get(guild.id);
            if (durum?.playing) continue;
            seseBaglan(guild, CONFIG.SES_KANALI_ID);
        }
    }, CONFIG.SES_KONTROL_ARALIGI_MS);
}

function botHazir() {
    if (hazirOldu) return;
    hazirOldu = true;
    sesVerisiniYukle();
    sunucuYedeginiYukle();
    whitelistYukle();
    slashKomutlariniKaydet();
    otomatikAktiflikZamanlayiciBaslat();
    sesWatchdogBaslat();
    console.log(`✅ ${client.user.tag} aktif! Ses, Müzik, Sohbet, Kalıcı Ses, Whitelist Oto-Geri Yükleme ve Aktiflik sistemleri hazır.`);

    const simdi = Date.now();
    for (const [, guild] of client.guilds.cache) {
        seseBaglan(guild, CONFIG.SES_KANALI_ID);
        sunucuyuYedekle(guild);

        for (const [, voiceState] of guild.voiceStates.cache) {
            if (voiceState.channelId && voiceState.member && !voiceState.member.user.bot) {
                aktifSesOturumlari.set(`${guild.id}:${voiceState.member.id}`, simdi);
            }
        }
    }
}

client.once('ready', botHazir);
client.once('clientReady', botHazir);

setInterval(() => {
    if (aktifSesOturumlari.size > 0) {
        aktifOturumlariFlushEt(true);
    }

    const simdi = Date.now();
    for (const [msgId, oturum] of sesPanelOturumlari.entries()) {
        if (oturum.expiresAt && oturum.expiresAt <= simdi) {
            sesPanelOturumlari.delete(msgId);
        }
    }
}, CONFIG.SES_KAYIT_ARALIGI_MS);

setInterval(() => {
    for (const [, guild] of client.guilds.cache) {
        sunucuyuYedekle(guild);
    }
}, CONFIG.SUNUCU_YEDEK_ARALIGI_MS);

client.on('channelCreate', (ch) => {
    if (ch.guild) sunucuyuYedekle(ch.guild);
});

client.on('channelUpdate', (_oldCh, newCh) => {
    if (newCh.guild) sunucuyuYedekle(newCh.guild);
});

client.on('roleCreate', (role) => {
    if (role.guild) sunucuyuYedekle(role.guild);
});

client.on('roleUpdate', (_oldRole, newRole) => {
    if (newRole.guild) sunucuyuYedekle(newRole.guild);
});

client.on('guildMemberUpdate', (oldMember, newMember) => {
    if (oldMember.roles.cache.size !== newMember.roles.cache.size) {
        sunucuyuYedekle(newMember.guild);
    }
});

client.on('channelDelete', async (channel) => {
    const guild = channel.guild;
    if (!guild) return;

    const kilitKey = `ch:${guild.id}:${channel.id}`;
    if (geriYuklemeKilidi.has(kilitKey)) return;
    geriYuklemeKilidi.add(kilitKey);

    try {
        const silenKisi = await silenKullaniciyiBul(guild, AuditLogEvent.ChannelDelete, channel.id);
        if (silenKisi && whitelistteMi(guild.id, silenKisi.id)) {
            console.log(`🛡️ Whitelist'teki ${silenKisi.tag} kanal sildi (#${channel.name}), geri yüklenmedi.`);
            if (sunucuYedegi[guild.id]?.kanallar) {
                delete sunucuYedegi[guild.id].kanallar[channel.id];
                sunucuYedeginiKaydet();
            }
        }
    } finally {
        setTimeout(() => geriYuklemeKilidi.delete(kilitKey), 5000);
    }
});

client.on('voiceStateUpdate', (oldState, newState) => {
    const guild = newState.guild || oldState.guild;
    if (!guild) return;

    const member = newState.member || oldState.member;
    if (member?.user?.bot) return;

    const userId = member?.id || newState.id || oldState.id;
    const simdi = Date.now();

    if (!oldState.channelId && newState.channelId) {
        aktifSesOturumlari.set(`${guild.id}:${userId}`, simdi);
    } else if (oldState.channelId && !newState.channelId) {
        oturumuKapatVeEkle(guild.id, userId, simdi);
    } else if (oldState.channelId !== newState.channelId) {
        if (!aktifSesOturumlari.has(`${guild.id}:${userId}`)) {
            aktifSesOturumlari.set(`${guild.id}:${userId}`, simdi);
        }
    }

    if (userId === client.user?.id && oldState.channelId && !newState.channelId) {
        const durum = muzikKuyruklari.get(guild.id);
        if (!durum?.playing) {
            setTimeout(() => seseBaglan(guild, CONFIG.SES_KANALI_ID), 2500);
        }
    }
});

client.on('interactionCreate', async (interaction) => {
    if (interaction.isChatInputCommand()) {
        if (!interaction.guild) {
            return interaction.reply({ content: '❌ Bu komut sadece sunucuda kullanılabilir.', flags: MessageFlags.Ephemeral });
        }

        if (interaction.commandName === 'oynat') {
            await interaction.deferReply();
            const query = interaction.options.getString('muzik', true);
            const sonuc = await muzikOynatIstegi(interaction.guild, interaction.member, interaction.channelId, query);
            return interaction.editReply(sonuc);
        }

        if (interaction.commandName === 'durdur') {
            return interaction.reply(muzikDurdurIstegi(interaction.guild.id));
        }

        if (interaction.commandName === 'atla') {
            return interaction.reply(muzikAtlaIstegi(interaction.guild.id));
        }

        if (interaction.commandName === 'sira') {
            return interaction.reply(muzikSiraMesaji(interaction.guild.id));
        }
    }

    if (interaction.isButton()) {
        const id = interaction.customId;
        if (id.startsWith('ses_geri_') || id.startsWith('ses_ileri_') || id.startsWith('ses_mod_')) {
            const requesterId = id.split('_')[2];
            if (interaction.user.id !== requesterId) {
                return interaction.reply({ content: '❌ Bu paneli sadece komutu kullanan kişi yönetebilir.', flags: MessageFlags.Ephemeral });
            }

            const oturum = sesPanelOturumlari.get(interaction.message.id) || { page: 0, mode: 'embed', expiresAt: Date.now() + 300000 };
            if (id.startsWith('ses_geri_')) oturum.page = Math.max(0, oturum.page - 1);
            if (id.startsWith('ses_ileri_')) oturum.page += 1;
            if (id.startsWith('ses_mod_')) oturum.mode = oturum.mode === 'embed' ? 'text' : 'embed';
            oturum.expiresAt = Date.now() + 300000;
            sesPanelOturumlari.set(interaction.message.id, oturum);

            const paket = sesSiralamaMesajPaketi(interaction.guild, requesterId, oturum.page, oturum.mode);
            return interaction.update(paket);
        }
    }

    if (interaction.isStringSelectMenu()) {
        if (interaction.customId.startsWith('ses_sec_')) {
            const hedefId = interaction.values[0];
            const ms = kullaniciToplamSesMs(interaction.guild.id, hedefId);
            const uye = interaction.guild.members.cache.get(hedefId);
            const ad = uye?.displayName || uye?.user?.username || hedefId;
            return interaction.reply({
                content: `🔊 **${ad}** toplam ses aktifliği: **${sureFormatla(ms)}**`,
                flags: MessageFlags.Ephemeral
            });
        }
    }
});

client.on('messageCreate', async (message) => {
    if (!message.guild || message.author.bot) return;

    const icerik = message.content?.trim();
    if (!icerik) return;

    if (icerik.startsWith(CONFIG.PREFIX)) {
        const rest = icerik.slice(CONFIG.PREFIX.length).trim();
        const [komut] = rest.split(/\s+/);
        const cmd = komut?.toLowerCase();

        if (cmd === 'aktiflik') {
            const sonuc = await aktiflikGonder(message.guild, CONFIG.AKTIFLIK_KANALI_ID);
            return message.reply(sonuc.ok ? `✅ Aktiflik raporu gönderildi: ${sonuc.channel}` : `❌ ${sonuc.reason}`);
        }

        if (cmd === 'sessira' || cmd === 'ses') {
            const paket = sesSiralamaMesajPaketi(message.guild, message.author.id, 0, 'embed');
            const msg = await message.reply(paket);
            sesPanelOturumlari.set(msg.id, { page: 0, mode: 'embed', expiresAt: Date.now() + 300000 });
            return;
        }

        if (cmd === 'yedekrol') {
            if (!message.member?.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
                return message.reply('❌ Bu komut için Rolleri Yönet yetkisi gerekli.');
            }
            await message.guild.members.fetch().catch(() => {});
            const hedefler = message.guild.members.cache.filter(m =>
                !m.user.bot && CONFIG.YEDEKROL_KAYNAK_ROLLERI.some(rId => m.roles.cache.has(rId))
            );
            const sonuc = await yedekRolDagıt(message.guild, hedefler, CONFIG.YEDEKROL_HEDEF_ROLLERI);
            return message.reply(sonuc);
        }

        return;
    }

    if (!CONFIG.SOHBET_KANALLARI.includes(message.channel.id)) return;

    const gecmis = sohbetHafizasi.get(message.channel.id) || [];
    gecmis.push({ role: 'user', name: message.member?.displayName || message.author.username, text: icerik });
    while (gecmis.length > CONFIG.SOHBET_HAFIZA_LIMITI) gecmis.shift();
    sohbetHafizasi.set(message.channel.id, gecmis);

    const simdi = Date.now();
    const sonZaman = kanalSonYanitZamani.get(message.channel.id) || 0;
    if (simdi - sonZaman < CONFIG.SOHBET_COOLDOWN_MS) return;

    if (/^https?:\/\/\S+$/i.test(icerik)) return;

    kanalSonYanitZamani.set(message.channel.id, simdi);

    let yanit = selamYanitiBul(icerik, message.channel.id);
    if (!yanit) {
        yanit = await aiSohbetYaniti(
            message.channel.id,
            message.member?.displayName || message.author.username,
            icerik
        ).catch(() => null);
    }
    if (!yanit) {
        yanit = kuralTabanliSohbet(icerik, message.member?.displayName || message.author.username, message.channel.id);
    }

    gecmis.push({ role: 'assistant', name: client.user.username, text: yanit });
    while (gecmis.length > CONFIG.SOHBET_HAFIZA_LIMITI) gecmis.shift();

    await message.reply({ content: yanit, allowedMentions: { repliedUser: false } }).catch(() => {});
});

const TOKEN = process.env.DISCORD_TOKEN || process.env.BOT_TOKEN;
if (!TOKEN) {
    console.error('❌ DISCORD_TOKEN veya BOT_TOKEN ortam değişkeni bulunamadı.');
    process.exit(1);
}
client.login(TOKEN);
