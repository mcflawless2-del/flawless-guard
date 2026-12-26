const http = require('http');
const {
    Client,
    GatewayIntentBits,
    EmbedBuilder,
    ChannelType,
    PermissionsBitField,
    REST,
    Routes,
    SlashCommandBuilder,
    MessageFlags
} = require('discord.js');
const {
    joinVoiceChannel,
    getVoiceConnection,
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
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildPresences
    ]
});

const CONFIG = {
    PREFIX: '!',
    BASLIK_ON_EKI: 'Flawless',
    SES_KANALI_ID: '1566865491614634012',
    AKTIFLIK_KANALI_ID: '1585179401476116501',
    AKTIFLIK_SAAT: 20,
    AKTIFLIK_DAKIKA: 0,
    TIMEZONE: 'Europe/Istanbul'
};

const muzikOynaticilar = new Map();
let hazirOldu = false;
let sonOtomatikAktiflikTarihi = '';

function seseBaglan(guild) {
    try {
        const channel = guild.channels.cache.get(CONFIG.SES_KANALI_ID);
        if (!channel || channel.type !== ChannelType.GuildVoice) {
            console.log('⚠️ 7/24 ses kanalı bulunamadı veya ses kanalı değil.');
            return;
        }

        joinVoiceChannel({
            channelId: channel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfMute: true,
            selfDeaf: false
        });
        console.log(`🔊 7/24 ses kanalına bağlanıldı: ${channel.name}`);
    } catch (err) {
        console.error('❌ Ses kanalına bağlanırken hata:', err.message);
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

async function slashKomutlariKaydet(botClient) {
    const token = process.env.BOT_TOKEN || process.env.DISCORD_TOKEN;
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
        await entersState(durum.connection, VoiceConnectionStatus.Ready, 15000);

        const stream = ytdl(sonraki.url, {
            filter: 'audioonly',
            quality: 'highestaudio',
            highWaterMark: 1 << 25,
            requestOptions: {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
                }
            }
        });

        stream.on('error', (err) => {
            console.error('❌ Ses akış hatası:', err.message);
            durum.aktif = false;
            siradakiSarkiyiCal(guildId);
        });

        const resource = createAudioResource(stream, {
            inlineVolume: true
        });

        if (resource.volume) {
            resource.volume.setVolume(0.7);
        }

        durum.player.play(resource);
    } catch (err) {
        console.error('❌ Ses oynatıcı hatası:', err.message);
        durum.aktif = false;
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
    console.log(`✅ ${client.user.tag} aktif! AFK, Müzik ve Aktiflik sistemleri hazır.`);
    slashKomutlariKaydet(client);
    otomatikAktiflikZamanlayiciBaslat();

    for (const [, guild] of client.guilds.cache) {
        seseBaglan(guild);
    }
}

client.once('clientReady', botHazir);

client.on('error', (err) => {
    console.error('❌ Discord Client Hatası:', err);
});

client.on('warn', (info) => {
    console.warn('⚠️ Discord Uyarısı:', info);
});

client.on('voiceStateUpdate', (oldState, newState) => {
    if (newState.member && newState.member.id === client.user?.id) {
        const durum = muzikOynaticilar.get(newState.guild.id);
        const connection = getVoiceConnection(newState.guild.id);
        if (!durum || !durum.aktif) {
            if (!newState.channelId || (newState.channelId !== CONFIG.SES_KANALI_ID && !connection)) {
                setTimeout(() => seseBaglan(newState.guild), 2000);
            }
        }
    }
});

client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;
    if (!message.content.startsWith(CONFIG.PREFIX)) return;

    const args = message.content.slice(CONFIG.PREFIX.length).trim().split(/ +/);
    const command = args.shift()?.toLowerCase();
    const icerik = args.join(' ').trim();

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

    if (command === 'oynat') {
        if (!icerik) {
            return message.reply('❌ Şarkı adı veya bağlantı yazmalısın. Örnek: `!oynat era7`');
        }

        const durumMesaji = await message.reply(`🔍 **${icerik}** aranıyor...`);
        await kullanicininSesineGelVeCal(message.guild, message.member, icerik, async (yanit) => {
            await durumMesaji.edit(yanit).catch(() => {});
        });
        return;
    }

    if (command === 'durdur') {
        const durdu = sarkiyiDurdur(message.guild.id);
        if (!durdu) {
            return message.reply('⚠️ Şu anda çalan veya kuyrukta bekleyen bir şarkı yok.');
        }
        return message.reply('⏹️ Çalan şarkı durduruldu ve kuyruk temizlendi.');
    }
});

client.on('interactionCreate', async (interaction) => {
    if (!interaction.guild || !interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'oynat') {
        const aramaMetni = interaction.options.getString('arama', true).trim();
        await interaction.deferReply();

        try {
            await kullanicininSesineGelVeCal(interaction.guild, interaction.member, aramaMetni, async (yanit) => {
                await interaction.editReply(yanit).catch(() => {});
            });
        } catch (err) {
            console.error('❌ /oynat hatası:', err.message);
            await interaction.editReply('❌ Şarkı oynatılırken bir hata oluştu.').catch(() => {});
        }
        return;
    }

    if (interaction.commandName === 'durdur') {
        const durdu = sarkiyiDurdur(interaction.guild.id);
        if (!durdu) {
            return interaction.reply({
                content: '⚠️ Şu anda çalan veya kuyrukta bekleyen bir şarkı yok.',
                flags: MessageFlags.Ephemeral
            });
        }
        return interaction.reply('⏹️ Çalan şarkı durduruldu ve kuyruk temizlendi.');
    }
});

process.on('unhandledRejection', (err) => {
    console.error('❌ İşlenmeyen Hata:', err);
});

const BOT_TOKEN = process.env.BOT_TOKEN || process.env.DISCORD_TOKEN;

if (!BOT_TOKEN) {
    console.error('❌ BOT_TOKEN veya DISCORD_TOKEN ortam değişkeni tanımlı değil.');
    process.exit(1);
}

console.log('⏳ Discord girişi başlatılıyor...');
setTimeout(() => {
    if (!hazirOldu) {
        console.warn('⚠️ 10 saniye geçti ama Discord hazır olayı gelmedi. Token, Intent veya Gateway bağlantısını kontrol edin.');
    }
}, 10000);

client.login(BOT_TOKEN).catch(err => {
    console.error('❌ Discord giriş hatası:', err.message);
});
