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
        GatewayIntentBits.GuildVoiceStates
    ]
});

const CONFIG = {
    PREFIX: '!',
    BASLIK_ON_EKI: 'Flawless',
    SES_KANALI_ID: '1566865491614634012',
    KLAN_ROLLERI: [
        '1580659480796987533',
        '1580281963841847469',
        '1580292507378389064',
        '1580281968363442387'
    ],
    KLAN_DM_GECIKME_MS: 450,
    TOPLU_DM_GECIKME_MS: 1200
};

const muzikOynaticilar = new Map();
let hazirOldu = false;

function bekle(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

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
    console.log(`✅ ${client.user.tag} aktif! AFK, DM ve Müzik sistemleri hazır.`);
    slashKomutlariKaydet(client);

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

    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        return message.reply('❌ Bu komutları sadece **Yöneticiler** kullanabilir.');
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
