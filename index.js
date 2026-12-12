const http = require('http');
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
    REST,
    Routes,
    SlashCommandBuilder
} = require('discord.js');
const {
    joinVoiceChannel,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    NoSubscriberBehavior,
    entersState,
    VoiceConnectionStatus
} = require('@discordjs/voice');
const ytSearch = require('yt-search');
const ytdl = require('@distube/ytdl-core');
const ffmpegPath = require('ffmpeg-static');

if (ffmpegPath) {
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
        GatewayIntentBits.GuildVoiceStates
    ]
});

const CONFIG = {
    PREFIX: '!',
    BASLIK_ON_EKI: 'Flawless',
    KLAN_ROLLERI: [
        '1580659480796987533',
        '1580281963841847469',
        '1580292507378389064',
        '1580281968363442387'
    ],
    KLAN_DM_GECIKME_MS: 450,
    TOPLU_DM_GECIKME_MS: 1200
};

const TICKET_CONFIG = {
    KOMUT: '!ticketkur',
    TICKET_KANALI_ID: '1525904683095294045',
    SORUMLU_ROL_ID: '1580286286118396004',
    KATEGORI_UST_ID: '1525904683095294045',
    BANNER_GORSEL_URL: '',
    KATEGORILER: [
        {
            label: 'Ekip Alım',
            value: 'ekip_alim',
            description: 'Ekip alım başvuruları ve soruları için',
            emoji: '⚔️'
        },
        {
            label: 'Gear Destek',
            value: 'gear_destek',
            description: 'Gear ve ekipman desteği',
            emoji: '🛡️'
        },
        {
            label: 'Merge',
            value: 'merge',
            description: 'Merge işlemleri hakkında destek',
            emoji: '🔗'
        },
        {
            label: 'Reklam ve İşbirliği',
            value: 'reklam_isbirligi',
            description: 'Reklam ve işbirliği teklifleri için',
            emoji: '🤝'
        },
        {
            label: 'Partnerlik',
            value: 'partnerlik',
            description: 'Partnerlik teklifleri ve görüşmeleri',
            emoji: '🤝'
        },
        {
            label: 'Çekiliş',
            value: 'cekilis',
            description: 'Çekiliş ödülleri ve teslimat işlemleri',
            emoji: '🎁'
        },
        {
            label: 'Diğer',
            value: 'diger',
            description: 'Diğer tüm soru ve talepleriniz için',
            emoji: '📌'
        }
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

const muzikOynaticilar = new Map();
let hazirOldu = false;

function bekle(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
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
        .replace(/^-|-\$/g, '')
        .slice(0, 14) || 'destek';
    return `${temizKategori}-${temizKisi}`;
}

async function slashKomutlariKaydet(botClient) {
    const token = process.env.BOT_TOKEN;
    if (!token || !botClient.user) return;

    const commands = [
        new SlashCommandBuilder()
            .setName('oynat')
            .setDescription('Bir parça, albüm veya çalma listesi oynatır.')
            .addStringOption(option =>
                option
                    .setName('arama')
                    .setDescription('Çalmak istediğiniz şarkı adı veya bağlantı')
                    .setRequired(true)
            )
            .toJSON(),
        new SlashCommandBuilder()
            .setName('durdur')
            .setDescription('Çalan şarkıyı durdurur ve kuyruğu temizler.')
            .toJSON()
    ];

    const rest = new REST({ version: '10' }).setToken(token);

    try {
        await rest.put(Routes.applicationCommands(botClient.user.id), { body: commands });
        console.log('✅ /oynat ve /durdur slash komutları kaydedildi.');
    } catch (err) {
        console.error('❌ Slash komut kaydedilemedi:', err.message);
    }
}

async function sarkiAra(sorgu) {
    if (ytdl.validateURL(sorgu)) {
        const info = await ytdl.getBasicInfo(sorgu).catch(() => null);
        if (info && info.videoDetails) {
            return {
                title: info.videoDetails.title,
                url: info.videoDetails.video_url
            };
        }
    }

    const sonuc = await ytSearch(sorgu).catch(() => null);
    if (sonuc && Array.isArray(sonuc.videos) && sonuc.videos.length > 0) {
        const ilk = sonuc.videos[0];
        return {
            title: ilk.title,
            url: ilk.url
        };
    }

    return null;
}

async function siradakiSarkiyiCal(guildId) {
    const durum = muzikOynaticilar.get(guildId);
    if (!durum) return;

    const sonraki = durum.kuyruk.shift();
    if (!sonraki) {
        durum.aktif = false;
        return;
    }

    durum.aktif = true;

    try {
        const stream = ytdl(sonraki.url, {
            filter: 'audioonly',
            quality: 'highestaudio',
            highWaterMark: 1 << 25
        });

        stream.on('error', (err) => {
            console.error('❌ Ses akış hatası:', err.message);
        });

        const resource = createAudioResource(stream);
        durum.player.play(resource);
    } catch (err) {
        console.error('❌ Oynatıcı kaynak hatası:', err.message);
        await siradakiSarkiyiCal(guildId);
    }
}

async function kullanicininSesineGelVeCal(guild, member, sorgu, bildirimFonksiyonu) {
    const voiceChannel = member?.voice?.channel;
    if (!voiceChannel) {
        return bildirimFonksiyonu('❌ Şarkı çalmak için önce bir **ses kanalına** girmen gerekiyor.');
    }

    const izinler = voiceChannel.permissionsFor(client.user);
    if (!izinler || !izinler.has(PermissionsBitField.Flags.Connect) || !izinler.has(PermissionsBitField.Flags.Speak)) {
        return bildirimFonksiyonu(`❌ **${voiceChannel.name}** kanalına bağlanmak veya konuşmak için yetkim yok.`);
    }

    const parca = await sarkiAra(sorgu);
    if (!parca) {
        return bildirimFonksiyonu(`❌ **"${sorgu}"** için şarkı bulunamadı.`);
    }

    let durum = muzikOynaticilar.get(guild.id);

    if (!durum) {
        const connection = joinVoiceChannel({
            channelId: voiceChannel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfMute: false,
            selfDeaf: true
        });

        await entersState(connection, VoiceConnectionStatus.Ready, 15000).catch(() => {});

        const player = createAudioPlayer({
            behaviors: {
                noSubscriber: NoSubscriberBehavior.Pause
            }
        });

        connection.subscribe(player);

        durum = {
            connection,
            player,
            kuyruk: [],
            aktif: false
        };

        player.on(AudioPlayerStatus.Idle, () => {
            siradakiSarkiyiCal(guild.id);
        });

        player.on('error', (err) => {
            console.error('❌ Ses oynatıcı hatası:', err.message);
            siradakiSarkiyiCal(guild.id);
        });

        muzikOynaticilar.set(guild.id, durum);
    } else if (durum.connection.joinConfig.channelId !== voiceChannel.id) {
        const yeniConnection = joinVoiceChannel({
            channelId: voiceChannel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfMute: false,
            selfDeaf: true
        });
        yeniConnection.subscribe(durum.player);
        durum.connection = yeniConnection;
    }

    durum.kuyruk.push(parca);

    if (!durum.aktif) {
        await siradakiSarkiyiCal(guild.id);
        return bildirimFonksiyonu(`🎶 **${voiceChannel.name}** kanalında çalınıyor: **[${parca.title}](${parca.url})**`);
    }

    return bildirimFonksiyonu(`➕ Kuyruğa eklendi: **[${parca.title}](${parca.url})**`);
}

function sarkiyiDurdur(guildId) {
    const durum = muzikOynaticilar.get(guildId);
    if (!durum) {
        return false;
    }

    durum.kuyruk = [];
    durum.aktif = false;

    try {
        durum.player.stop(true);
    } catch (err) {
        console.error('❌ Oynatıcı durdurulurken hata:', err.message);
    }

    return true;
}

function botHazir() {
    if (hazirOldu) return;
    hazirOldu = true;
    console.log(`✅ ${client.user.tag} aktif! DM, Ticket ve Müzik sistemleri hazır.`);
    slashKomutlariKaydet(client);
}

client.once('ready', botHazir);
client.once('clientReady', botHazir);

client.on('error', (err) => {
    console.error('❌ Discord Client Hatası:', err);
});

client.on('warn', (info) => {
    console.warn('⚠️ Discord Uyarısı:', info);
});

client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;

    if (message.content.trim().toLowerCase() === TICKET_CONFIG.KOMUT) {
        if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
            return message.reply('❌ Bu komutu sadece **Yöneticiler** kullanabilir.');
        }

        const hedefKanal =
            message.guild.channels.cache.get(TICKET_CONFIG.TICKET_KANALI_ID) ||
            await message.guild.channels.fetch(TICKET_CONFIG.TICKET_KANALI_ID).catch(() => null);

        if (!hedefKanal || hedefKanal.type !== ChannelType.GuildText) {
            return message.reply(`❌ Belirtilen ticket kanalı (\`${TICKET_CONFIG.TICKET_KANALI_ID}\`) bulunamadı.`);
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

        if (message.channel.id !== hedefKanal.id) {
            const bilgi = await message.channel.send(`✅ Destek menüsü ${hedefKanal} kanalına kuruldu.`);
            setTimeout(() => bilgi.delete().catch(() => {}), 5000);
        }
        return;
    }

    if (!message.content.startsWith(CONFIG.PREFIX)) return;

    const args = message.content.slice(CONFIG.PREFIX.length).trim().split(/ +/);
    const command = args.shift()?.toLowerCase();
    const icerik = args.join(' ').trim();

    if (command === 'oynat') {
        if (!icerik) {
            return message.reply('❌ Şarkı adı veya bağlantı yazmalısın. Örnek: `!oynat era7`');
        }

        const durumMesaji = await message.reply(`🔍 **${icerik}** aranıyor...`);
        await kullan
