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

let play = null;
try {
    play = require('play-dl');
} catch {
    console.warn('⚠️ play-dl bulunamadı; müzik komutları için `npm install play-dl` veya `yarn add play-dl` kur.');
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
    SES_SAYFA_BOYUTU: 10
};

const TICKET_CONFIG = {
    KOMUT: '!ticketkur',
    KATEGORI_UST_ID: '1525904683095294045',
    SORUMLU_ROL_ID: '1580286286118396004',
    BANNER_GORSEL_URL: '',
    KATEGORILER: [
        { label: 'Ekip Alım', value: 'ekip_alim', description: 'Ekip alım başvuruları ve soruları için', emoji: '⚔️' },
        { label: 'Gear Destek', value: 'gear_destek', description: 'Gear ve ekipman desteği', emoji: '🛡️' },
        { label: 'Merge', value: 'merge', description: 'Merge işlemleri hakkında destek', emoji: '🔗' },
        { label: 'Reklam ve İşbirliği', value: 'reklam_isbirligi', description: 'Reklam ve işbirliği teklifleri için', emoji: '🤝' },
        { label: 'Partnerlik', value: 'partnerlik', description: 'Partnerlik teklifleri ve görüşmeleri', emoji: '🤝' },
        { label: 'Çekiliş', value: 'cekilis', description: 'Çekiliş ödülleri ve teslimat işlemleri', emoji: '🎁' },
        { label: 'Diğer', value: 'diger', description: 'Diğer tüm soru ve talepleriniz için', emoji: '📌' }
    ]
};

const EKIP_ALIM_FORMU = `#   FlawLess Ekip Alım Soruları

**・Oyun İçi Adınız : **
**・Yaşınız :**
**・Tierınız (Kit Belirterek Yazınız) :**
**・Klan Tagını Alırmısınız :**
**・Toplantı / Siege Gelirmisiniz : **
**・Günlük Ses Aktifliğiniz :**
** ・Kont Alıcağız Kabul Ediyormusun**:
*Formu Doldurarak Cevaplarınızı İletiniz* 

  Flawless #12.12.2026 — Yetkililer en kısa sürede ilgilenecektir.`;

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

function guvenliKanalAdi(kullaniciAdi, kategoriAdi) {
    const temizKisi = kullaniciAdi
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '')
        .slice(0, 12) || 'uye';
    const temizKategori = kategoriAdi
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 14) || 'destek';
    return `${temizKategori}-${temizKisi}`;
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

        if (mevcutBaglanti && botKanaldaMi && mevcutBaglanti.state.status !== VoiceConnectionStatus.Destroyed) {
            return mevcutBaglanti;
        }

        const selfMute = channel.id === CONFIG.SES_KANALI_ID;

        const connection = joinVoiceChannel({
            channelId: channel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfMute,
            selfDeaf: false
        });

        connection.on('stateChange', (_oldState, newState) => {
            if (
                newState.status === VoiceConnectionStatus.Disconnected ||
                newState.status === VoiceConnectionStatus.Destroyed
            ) {
                setTimeout(() => seseBaglan(guild, kanalId), 3000);
            }
        });

        return connection;
    } catch (err) {
        console.error('❌ Ses kanalına bağlanırken hata:', err.message);
        return null;
    } finally {
        setTimeout(() => sesBaglantiKilidi.delete(guild.id), 3000);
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
    if (!play) return null;
    const temiz = query.trim();
    const gecerliUrl = play.yt_validate(temiz);

    if (gecerliUrl === 'video') {
        const info = await play.video_info(temiz);
        return {
            title: info.video_details.title || temiz,
            url: info.video_details.url || temiz,
            duration: info.video_details.durationRaw || 'Bilinmiyor'
        };
    }

    const sonuclar = await play.search(temiz, { limit: 1 });
    const video = sonuclar?.[0];
    if (!video) return null;

    return {
        title: video.title || temiz,
        url: video.url,
        duration: video.durationRaw || 'Bilinmiyor'
    };
}

async function muzikCal(guildId, song) {
    if (!play) return;
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;

    const durum = muzikDurumuGetir(guildId);
    const connection = getVoiceConnection(guildId);
    if (!connection) return;

    const stream = await play.stream(song.url);
    const resource = createAudioResource(stream.stream, {
        inputType: stream.type
    });

    durum.current = song;
    durum.playing = true;
    connection.subscribe(durum.player);
    durum.player.play(resource);
}

async function muzikOynatIstegi(guild, member, textChannelId, query) {
    if (!play) {
        return '❌ Müzik modülü (`play-dl`) kurulu değil.';
    }

    const voiceChannel = member?.voice?.channel;
    if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
        return '❌ Müzik çalmak için önce bir ses kanalına gir.';
    }

    const song = await muzikAra(query).catch(() => null);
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
    console.log(`✅ ${client.user.tag} aktif! Ses, Müzik, DM, Ticket, Kalıcı Ses, Whitelist Oto-Geri Yükleme ve Aktiflik sistemleri hazır.`);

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
            return;
        }

        const yedek = sunucuYedegi[guild.id]?.kanallar?.[channel.id];
        const overwrites = yedek?.overwrites?.map(ow => ({
            id: ow.id,
            type: ow.type,
            allow: BigInt(ow.allow),
            deny: BigInt(ow.deny)
        })) || channel.permissionOverwrites?.cache.map(ow => ({
            id: ow.id,
            type: ow.type,
            allow: ow.allow.bitfield,
            deny: ow.deny.bitfield
        })) || [];

        const parentId = yedek?.parentId ?? channel.parentId ?? null;
        const hedefParent = parentId && guild.channels.cache.has(parentId) ? parentId : null;

        const createOptions = {
            name: yedek?.name || channel.name,
            type: yedek?.type ?? channel.type,
            parent: hedefParent,
            position: yedek?.position ?? channel.position,
            permissionOverwrites: overwrites,
            reason: 'Silinen kanal otomatik geri yüklendi'
        };

        if (createOptions.type === ChannelType.GuildText || createOptions.type === ChannelType.GuildAnnouncement) {
            createOptions.topic = yedek?.topic ?? channel.topic ?? undefined;
            createOptions.nsfw = yedek?.nsfw ?? Boolean(channel.nsfw);
            createOptions.rateLimitPerUser = yedek?.rateLimitPerUser ?? channel.rateLimitPerUser ?? 0;
        }

        if (createOptions.type === ChannelType.GuildVoice || createOptions.type === ChannelType.GuildStageVoice) {
            if (yedek?.bitrate) createOptions.bitrate = yedek.bitrate;
            if (typeof yedek?.userLimit === 'number') createOptions.userLimit = yedek.userLimit;
        }

        const yeniKanal = await guild.channels.create(createOptions);

        if (sunucuYedegi[guild.id]?.kanallar) {
            delete sunucuYedegi[guild.id].kanallar[channel.id];
            sunucuYedegi[guild.id].kanallar[yeniKanal.id] = kanalKaydiOlustur(yeniKanal);
            sunucuYedeginiKaydet();
        }
    } catch (err) {
        console.error('❌ Kanal geri yüklenemedi:', err.message);
    } finally {
        setTimeout(() => geriYuklemeKilidi.delete(kilitKey), 5000);
    }
});

client.on('roleDelete', async (role) => {
    const guild = role.guild;
    if (!guild || role.managed) return;

    const kilitKey = `role:${guild.id}:${role.id}`;
    if (geriYuklemeKilidi.has(kilitKey)) return;
    geriYuklemeKilidi.add(kilitKey);

    try {
        const silenKisi = await silenKullaniciyiBul(guild, AuditLogEvent.RoleDelete, role.id);
        if (silenKisi && whitelistteMi(guild.id, silenKisi.id)) {
            console.log(`🛡️ Whitelist'teki ${silenKisi.tag} rol sildi (@${role.name}), geri yüklenmedi.`);
            if (sunucuYedegi[guild.id]?.roller) {
                delete sunucuYedegi[guild.id].roller[role.id];
                sunucuYedeginiKaydet();
            }
            return;
        }

        const yedek = sunucuYedegi[guild.id]?.roller?.[role.id];
        const yeniRol = await guild.roles.create({
            name: yedek?.name || role.name,
            color: yedek?.color ?? role.color,
            hoist: yedek?.hoist ?? role.hoist,
            position: yedek?.position ?? role.position,
            permissions: yedek?.permissions ? BigInt(yedek.permissions) : role.permissions.bitfield,
            mentionable: yedek?.mentionable ?? role.mentionable,
            reason: 'Silinen rol otomatik geri yüklendi'
        });

        const uyeler = yedek?.members || [];
        if (uyeler.length > 0) {
            await guild.members.fetch().catch(() => {});
            for (const userId of uyeler) {
                const member = guild.members.cache.get(userId);
                if (!member || member.user.bot) continue;
                await member.roles.add(yeniRol, 'Silinen rol otomatik geri verildi').catch(() => {});
                await bekle(CONFIG.ROL_VERME_GECIKME_MS);
            }
        }

        if (sunucuYedegi[guild.id]?.roller) {
            delete sunucuYedegi[guild.id].roller[role.id];
            sunucuYedegi[guild.id].roller[yeniRol.id] = rolKaydiOlustur(yeniRol, uyeler);
            sunucuYedeginiKaydet();
        }
    } catch (err) {
        console.error('❌ Rol geri yüklenemedi:', err.message);
    } finally {
        setTimeout(() => geriYuklemeKilidi.delete(kilitKey), 5000);
    }
});

client.on('error', (err) => {
    console.error('❌ Discord Client Hatası:', err);
});

client.on('warn', (info) => {
    console.warn('⚠️ Discord Uyarısı:', info);
});

client.on('shardDisconnect', (event, id) => {
    console.warn(`⚠️ Shard ${id} bağlantısı kesildi (kod: ${event.code}).`);
});

client.on('voiceStateUpdate', (oldState, newState) => {
    const guildId = newState.guild.id;
    const member = newState.member || oldState.member;
    if (!member || member.user?.bot) return;

    const userId = member.id;
    const simdi = Date.now();

    if (userId === client.user?.id) {
        const durum = muzikKuyruklari.get(guildId);
        if (durum?.playing) return;
        const connection = getVoiceConnection(guildId);
        if (newState.channelId !== CONFIG.SES_KANALI_ID || !connection) {
            setTimeout(() => seseBaglan(newState.guild, CONFIG.SES_KANALI_ID), 2000);
        }
        return;
    }

    const oncekiKanal = oldState.channelId;
    const yeniKanal = newState.channelId;

    if (!oncekiKanal && yeniKanal) {
        aktifSesOturumlari.set(`${guildId}:${userId}`, simdi);
    } else if (oncekiKanal && !yeniKanal) {
        oturumuKapatVeEkle(guildId, userId, simdi);
        sesVerisiniKaydet();
    } else if (oncekiKanal && yeniKanal && oncekiKanal !== yeniKanal) {
        oturumuKapatVeEkle(guildId, userId, simdi);
        aktifSesOturumlari.set(`${guildId}:${userId}`, simdi);
        sesVerisiniKaydet();
    }
});

client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;

    if (message.content.trim().toLowerCase() === TICKET_CONFIG.KOMUT) {
        if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
            return message.reply('❌ Bu komutu sadece **Yöneticiler** kullanabilir.');
        }

        const hedefKanal = message.channel;
        if (!hedefKanal || hedefKanal.type !== ChannelType.GuildText) {
            return message.reply('❌ Bu komut sadece bir metin kanalında kullanılabilir.');
        }

        const panelEmbed = new EmbedBuilder()
            .setColor('#8B0000')
            .setTitle('🏆 Flawless | Destek Merkezi')
            .setDescription(
                'Merhaba! **Flawless** destek sistemine hoş geldin.\n' +
                'Destek talebi oluşturmak için aşağıdaki menüden sana uygun kategoriyi seçebilirsin.\n\n' +
                '> ⚠️ *Gereksiz yere talep açmak yaptırım sebebidir.*'
            )
            .setFooter({ text: 'Flawless Destek Sistemi' })
            .setTimestamp();

        if (TICKET_CONFIG.BANNER_GORSEL_URL) {
            panelEmbed.setImage(TICKET_CONFIG.BANNER_GORSEL_URL);
        }

        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId('flawless_ticket_secim')
            .setPlaceholder('Seçim yapın...')
            .addOptions(
                TICKET_CONFIG.KATEGORILER.map(kat => ({
                    label: kat.label,
                    value: kat.value,
                    description: kat.description,
                    emoji: kat.emoji
                }))
            );

        const row = new ActionRowBuilder().addComponents(selectMenu);

        await hedefKanal.send({
            embeds: [panelEmbed],
            components: [row]
        });

        await message.delete().catch(() => {});
        return;
    }

    if (!message.content.startsWith(CONFIG.PREFIX)) return;

    const args = message.content.slice(CONFIG.PREFIX.length).trim().split(/ +/);
    const command = args.shift()?.toLowerCase();
    const icerik = args.join(' ').trim();

    if (command === 'oynat' || command === 'play') {
        if (!icerik) {
            return message.reply('❌ Kullanım: `!oynat <müzik ismi veya link>`');
        }
        const sonuc = await muzikOynatIstegi(message.guild, message.member, message.channel.id, icerik);
        return message.reply(sonuc);
    }

    if (command === 'durdur' || command === 'stop') {
        return message.reply(muzikDurdurIstegi(message.guild.id));
    }

    if (command === 'atla' || command === 'skip') {
        return message.reply(muzikAtlaIstegi(message.guild.id));
    }

    if (command === 'sira' || command === 'queue') {
        return message.reply(muzikSiraMesaji(message.guild.id));
    }

    if (command === 'whitelist' || command === 'wl') {
        if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
            return message.reply('❌ Bu komutu sadece **Yöneticiler** kullanabilir.');
        }

        const altKomut = args[0]?.toLowerCase();
        const guildId = message.guild.id;
        whitelistVerisi[guildId] = Array.isArray(whitelistVerisi[guildId]) ? whitelistVerisi[guildId] : [];

        if (altKomut === 'liste' || !altKomut) {
            const liste = whitelistListesi(guildId);
            if (!liste.length) {
                return message.reply('🛡️ Whitelist şu anda boş.');
            }
            return message.reply(`🛡️ **Whitelist Kullanıcıları:**\n${liste.map(id => `• <@${id}> (\`${id}\`)`).join('\n')}`);
        }

        const hedefId =
            message.mentions.users.first()?.id ||
            args[1]?.replace(/[<@!>]/g, '');

        if (!hedefId) {
            return message.reply('❌ Kullanım: `!whitelist ekle @kişi`, `!whitelist sil @kişi`, `!whitelist liste`');
        }

        if (altKomut === 'ekle') {
            if (!whitelistVerisi[guildId].includes(hedefId)) {
                whitelistVerisi[guildId].push(hedefId);
                whitelistKaydet();
            }
            return message.reply(`✅ <@${hedefId}> whitelist'e eklendi.`);
        }

        if (altKomut === 'sil' || altKomut === 'cikar' || altKomut === 'çıkar') {
            whitelistVerisi[guildId] = whitelistVerisi[guildId].filter(id => id !== hedefId);
            whitelistKaydet();
            return message.reply(`🗑️ <@${hedefId}> whitelist'ten çıkarıldı.`);
        }

        return message.reply('❌ Geçersiz alt komut. Kullanım: `!whitelist ekle | sil | liste`');
    }

    if (command === 'aktiflik') {
        if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
            return message.reply('❌ Bu komutu sadece **Yöneticiler** kullanabilir.');
        }

        const hedefKanalId = args[0]?.replace(/[<@!>#]/g, '') || message.channel.id;
        const sonuc = await aktiflikGonder(message.guild, hedefKanalId);

        if (!sonuc.ok) {
            return message.reply(`❌ ${sonuc.reason}`);
        }

        return message.reply(`✅ Aktiflik raporu ${sonuc.channel} kanalına gönderildi.`);
    }

    if (command === 'ses' || command === 'sesaktiflik') {
        aktifOturumlariFlushEt(false);
        await message.guild.members.fetch().catch(() => {});

        const etiketliUye = message.mentions.members.first();
        const argId = args[0]?.replace(/[<@!>]/g, '');
        const hedefUye =
            etikliUye ||
            (argId ? await message.guild.members.fetch(argId).catch(() => null) : null);

        if (hedefUye) {
            const ms = kullaniciToplamSesMs(message.guild.id, hedefUye.id);
            const liste = sunucuSesSiralamasi(message.guild);
            const siraIdx = liste.findIndex(x => x.userId === hedefUye.id);
            const siraText = siraIdx >= 0 ? `#${siraIdx + 1}` : 'Sıralamada yok';

            const embed = new EmbedBuilder()
                .setColor('#8B0000')
                .setTitle('🔊 Ses Aktifliği')
                .setDescription(
                    `${hedefUye} kullanıcısının bu sunucudaki toplam ses aktifliği:\n` +
                    `⏱️ Süre: **${sureFormatla(ms)}**\n` +
                    `🏆 Sıralama: **${siraText}**`
                )
                .setThumbnail(hedefUye.user.displayAvatarURL())
                .setFooter({ text: 'Flawless Ses Takip Sistemi' })
                .setTimestamp();

            return message.reply({ embeds: [embed] });
        }

        const paket = sesSiralamaMesajPaketi(message.guild, message.author.id, 0, 'embed');
        const gonderilen = await message.reply(paket);

        sesPanelOturumlari.set(gonderilen.id, {
            guildId: message.guild.id,
            ownerId: message.author.id,
            page: 0,
            mode: 'embed',
            expiresAt: Date.now() + 10 * 60 * 1000
        });
        return;
    }

    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        return message.reply('❌ Bu komutları sadece **Yöneticiler** kullanabilir.');
    }

    if (command === 'yedekrol') {
        const durumMesaji = await message.reply('Başladı');

        try {
            await message.guild.members.fetch();
        } catch (err) {
            console.error('❌ Üyeler çekilemedi:', err.message);
            return durumMesaji.edit('❌ Üyeler çekilemedi. İşlem tamamlandı').catch(() => {});
        }

        const hedefUyeler = message.guild.members.cache.filter(
            member =>
                !member.user.bot &&
                CONFIG.YEDEKROL_KAYNAK_ROLLERI.some(rolId => member.roles.cache.has(rolId))
        );

        const sonucMesaji = await yedekRolDagıt(message.guild, hedefUyeler, CONFIG.YEDEKROL_HEDEF_ROLLERI);
        return durumMesaji.edit(sonucMesaji).catch(() => {});
    }

    if (command !== 'klandm' && command !== 'topludm') return;

    if (!icerik) {
        return message.reply(
            `❌ Gönderilecek mesajı yazmalısın.\nÖrnek: \`!${command} Duyuru mesajı buraya\``
        );
    }

    const durumMesaji = await message.reply('⏳ Üyeler listeleniyor, lütfen bekle...');

    try {
        await message.guild.members.fetch();
    } catch (err) {
        console.error('❌ Üyeler çekilemedi:', err.message);
        return durumMesaji.edit('❌ Sunucu üyeleri çekilirken bir hata oluştu. **Server Members Intent** açık mı kontrol et.');
    }

    const hedefUyeler =
        command === 'klandm'
            ? message.guild.members.cache.filter(
                  member =>
                      !member.user.bot &&
                      CONFIG.KLAN_ROLLERI.some(rolId => member.roles.cache.has(rolId))
              )
            : message.guild.members.cache.filter(member => !member.user.bot);

    if (hedefUyeler.size === 0) {
        return durumMesaji.edit('⚠️ Mesaj gönderilecek uygun üye bulunamadı.');
    }

    const embedBaslik =
        command === 'klandm'
            ? `📢 ${CONFIG.BASLIK_ON_EKI} | Klan Duyurusu`
            : `📢 ${CONFIG.BASLIK_ON_EKI} | Toplu Duyuru`;

    const dmEmbed = new EmbedBuilder()
        .setColor('#8B0000')
        .setTitle(embedBaslik)
        .setDescription(icerik)
        .setFooter({
            text: `Gönderen: ${message.author.tag}`,
            iconURL: message.author.displayAvatarURL()
        })
        .setTimestamp();

    const gecikme = command === 'klandm' ? CONFIG.KLAN_DM_GECIKME_MS : CONFIG.TOPLU_DM_GECIKME_MS;

    let basarili = 0;
    let basarisiz = 0;
    let islenen = 0;

    for (const [, member] of hedefUyeler) {
        islenen++;
        try {
            await member.send({ embeds: [dmEmbed] });
            basarili++;
        } catch {
            basarisiz++;
        }

        if (islenen % 15 === 0 || islenen === hedefUyeler.size) {
            await durumMesaji
                .edit(
                    `⏳ **Gönderim Devam Ediyor...** (${islenen}/${hedefUyeler.size})\n` +
                    `📨 Başarılı: **${basarili}** | 🔒 Kapalı/Hata: **${basarisiz}**`
                )
                .catch(() => {});
        }

        await bekle(gecikme);
    }

    await durumMesaji.edit(
        `✅ **DM Gönderimi Tamamlandı!**\n` +
        `👥 Hedef Üye: **${hedefUyeler.size}**\n` +
        `📨 Başarılı: **${basarili}**\n` +
        `🔒 DM Kapalı / Hata: **${basarisiz}**`
    );
});

client.on('interactionCreate', async (interaction) => {
    if (!interaction.guild) return;

    if (interaction.isChatInputCommand()) {
        if (interaction.commandName === 'oynat') {
            const muzik = interaction.options.getString('muzik', true);
            await interaction.deferReply();
            const sonuc = await muzikOynatIstegi(interaction.guild, interaction.member, interaction.channel.id, muzik);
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

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('ses_sec_')) {
        aktifOturumlariFlushEt(false);
        const secilenUserId = interaction.values[0];
        const ms = kullaniciToplamSesMs(interaction.guild.id, secilenUserId);
        const liste = sunucuSesSiralamasi(interaction.guild);
        const siraIdx = liste.findIndex(x => x.userId === secilenUserId);

        return interaction.reply({
            content: `🔊 <@${secilenUserId}> — Toplam Ses Aktifliği: **${sureFormatla(ms)}** (${siraIdx >= 0 ? `#${siraIdx + 1}` : 'Sıralamada yok'})`,
            flags: MessageFlags.Ephemeral
        });
    }

    if (interaction.isButton() && (
        interaction.customId.startsWith('ses_geri_') ||
        interaction.customId.startsWith('ses_ileri_') ||
        interaction.customId.startsWith('ses_mod_')
    )) {
        aktifOturumlariFlushEt(false);

        const oturum = sesPanelOturumlari.get(interaction.message.id) || {
            guildId: interaction.guild.id,
            ownerId: interaction.user.id,
            page: 0,
            mode: 'embed'
        };

        if (interaction.customId.startsWith('ses_geri_')) {
            oturum.page = Math.max(0, oturum.page - 1);
        } else if (interaction.customId.startsWith('ses_ileri_')) {
            oturum.page += 1;
        } else if (interaction.customId.startsWith('ses_mod_')) {
            oturum.mode = oturum.mode === 'embed' ? 'text' : 'embed';
        }

        const paket = sesSiralamaMesajPaketi(interaction.guild, oturum.ownerId, oturum.page, oturum.mode);
        sesPanelOturumlari.set(interaction.message.id, oturum);
        return interaction.update(paket);
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'flawless_ticket_secim') {
        const secilenDeger = interaction.values[0];
        const kategoriBilgi = TICKET_CONFIG.KATEGORILER.find(k => k.value === secilenDeger);
        if (!kategoriBilgi) return;

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const mevcutKanal = interaction.guild.channels.cache.find(
            ch =>
                ch.type === ChannelType.GuildText &&
                ch.topic &&
                ch.topic.includes(`ticket_sahibi:${interaction.user.id}`)
        );

        if (mevcutKanal) {
            return interaction.editReply({
                content: `⚠️ Zaten açık bir destek talebin bulunuyor: ${mevcutKanal}`
            });
        }

        const ustKategori =
            interaction.guild.channels.cache.get(TICKET_CONFIG.KATEGORI_UST_ID) ||
            await interaction.guild.channels.fetch(TICKET_CONFIG.KATEGORI_UST_ID).catch(() => null);

        if (!ustKategori || ustKategori.type !== ChannelType.GuildCategory) {
            return interaction.editReply({
                content: `❌ Belirtilen ticket kategorisi (\`${TICKET_CONFIG.KATEGORI_UST_ID}\`) bulunamadı veya kategori değil.`
            });
        }

        const kanalAdi = guvenliKanalAdi(interaction.user.username, kategoriBilgi.label);

        const izinler = [
            {
                id: interaction.guild.roles.everyone.id,
                deny: [PermissionsBitField.Flags.ViewChannel]
            },
            {
                id: interaction.user.id,
                allow: [
                    PermissionsBitField.Flags.ViewChannel,
                    PermissionsBitField.Flags.SendMessages,
                    PermissionsBitField.Flags.ReadMessageHistory,
                    PermissionsBitField.Flags.AttachFiles
                ]
            },
            {
                id: TICKET_CONFIG.SORUMLU_ROL_ID,
                allow: [
                    PermissionsBitField.Flags.ViewChannel,
                    PermissionsBitField.Flags.SendMessages,
                    PermissionsBitField.Flags.ReadMessageHistory,
                    PermissionsBitField.Flags.ManageChannels
                ]
            }
        ];

        if (client.user) {
            izinler.push({
                id: client.user.id,
                allow: [
                    PermissionsBitField.Flags.ViewChannel,
                    PermissionsBitField.Flags.SendMessages,
                    PermissionsBitField.Flags.ReadMessageHistory,
                    PermissionsBitField.Flags.ManageChannels
                ]
            });
        }

        try {
            const acilanKanal = await interaction.guild.channels.create({
                name: kanalAdi,
                type: ChannelType.GuildText,
                parent: ustKategori.id,
                topic: `ticket_sahibi:${interaction.user.id} | kategori:${kategoriBilgi.label}`,
                permissionOverwrites: izinler
            });

            const icerikEmbed = new EmbedBuilder()
                .setColor('#8B0000')
                .setTitle(`${kategoriBilgi.emoji} ${kategoriBilgi.label} Talebi`)
                .setDescription(
                    `Merhaba ${interaction.user}, **${kategoriBilgi.label}** kategorisinde destek talebin açıldı.\n` +
                    `Yetkililer (<@&${TICKET_CONFIG.SORUMLU_ROL_ID}>) en kısa sürede seninle ilgilenecektir.\n\n` +
                    `Talebi üstlenmek için **Bileti Üstlen**, kapatmak için **Talebi Kapat** butonunu kullanabilirsiniz.`
                )
                .setFooter({ text: 'Flawless Destek Sistemi' })
                .setTimestamp();

            const ustlenButon = new ButtonBuilder()
                .setCustomId('flawless_ticket_ustlen')
                .setLabel('Bileti Üstlen')
                .setStyle(ButtonStyle.Success)
                .setEmoji('🙋‍♂️');

            const kapatButon = new ButtonBuilder()
                .setCustomId('flawless_ticket_kapat')
                .setLabel('Talebi Kapat')
                .setStyle(ButtonStyle.Danger)
                .setEmoji('🔒');

            const butonRow = new ActionRowBuilder().addComponents(ustlenButon, kapatButon);

            await acilanKanal.send({
                content: `${interaction.user} | <@&${TICKET_CONFIG.SORUMLU_ROL_ID}>`,
                embeds: [icerikEmbed],
                components: [butonRow]
            });

            if (kategoriBilgi.value === 'ekip_alim') {
                await acilanKanal.send(EKIP_ALIM_FORMU);
            }

            await interaction.editReply({
                content: `✅ Destek talebin oluşturuldu: ${acilanKanal}`
            });
        } catch (err) {
            console.error('❌ Ticket kanalı oluşturulurken hata:', err.message);
            await interaction.editReply({
                content: '❌ Ticket kanalı açılamadı. Botun **Kanalları Yönet** yetkisine sahip olduğundan emin olun.'
            });
        }
    }

    if (interaction.isButton() && interaction.customId === 'flawless_ticket_ustlen') {
        const yetkiliMi =
            interaction.member.permissions.has(PermissionsBitField.Flags.Administrator) ||
            interaction.member.roles.cache.has(TICKET_CONFIG.SORUMLU_ROL_ID);

        if (!yetkiliMi) {
            return interaction.reply({
                content: '❌ Bu bileti yalnızca yetkililer üstlenebilir.',
                flags: MessageFlags.Ephemeral
            });
        }

        const guncelUstlenButon = new ButtonBuilder()
            .setCustomId('flawless_ticket_ustlen')
            .setLabel(`Üstlenildi: ${interaction.user.username}`)
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('✅')
            .setDisabled(true);

        const kapatButon = new ButtonBuilder()
            .setCustomId('flawless_ticket_kapat')
            .setLabel('Talebi Kapat')
            .setStyle(ButtonStyle.Danger)
            .setEmoji('🔒');

        const yeniRow = new ActionRowBuilder().addComponents(guncelUstlenButon, kapatButon);

        await interaction.update({ components: [yeniRow] });
        await interaction.followUp({
            content: `✅ Bu bilet ${interaction.user} tarafından üstlenildi.`
        });
    }

    if (interaction.isButton() && interaction.customId === 'flawless_ticket_kapat') {
        const yetkiliMi =
            interaction.member.permissions.has(PermissionsBitField.Flags.Administrator) ||
            interaction.member.roles.cache.has(TICKET_CONFIG.SORUMLU_ROL_ID);

        const kanalSahibiMi =
            interaction.channel.topic &&
            interaction.channel.topic.includes(`ticket_sahibi:${interaction.user.id}`);

        if (!yetkiliMi && !kanalSahibiMi) {
            return interaction.reply({
                content: '❌ Bu talebi kapatma yetkin yok.',
                flags: MessageFlags.Ephemeral
            });
        }

        await interaction.reply('🔒 Destek talebi 3 saniye içinde kapatılıyor...');

        setTimeout(async () => {
            await interaction.channel.delete().catch(() => {});
        }, 3000);
    }
});

for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
        aktifOturumlariFlushEt(true);
        for (const [, guild] of client.guilds.cache) {
            sunucuyuYedekle(guild);
        }
        process.exit(0);
    });
}

process.on('unhandledRejection', (err) => {
    console.error('❌ İşlenmeyen Promise Hatası:', err);
});

process.on('uncaughtException', (err) => {
    console.error('❌ Yakalanmamış İstisna:', err);
    aktifOturumlariFlushEt(true);
});

client.login(process.env.DISCORD_TOKEN || process.env.BOT_TOKEN);
