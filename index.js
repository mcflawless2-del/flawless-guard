const http = require('http');
const {
    Client,
    GatewayIntentBits,
    EmbedBuilder,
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
const play = require('play-dl');

const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Flawless DM & Muzik bot aktif!');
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

const muzikOynaticilar = new Map();
let hazirOldu = false;

function bekle(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function slashKomutlariKaydet(botClient) {
    const token = process.env.BOT_TOKEN;
    if (!token || !botClient.user) return;

    const commands = [
        new SlashCommandBuilder()
            .setName('oynat')
            .setDescription('Bir parca, album veya calma listesi oynatir.')
            .addStringOption(option =>
                option
                    .setName('arama')
                    .setDescription('Calmak istediginiz sarki adi veya baglanti')
                    .setRequired(true)
            )
            .toJSON()
    ];

    const rest = new REST({ version: '10' }).setToken(token);

    try {
        await rest.put(Routes.applicationCommands(botClient.user.id), { body: commands });
        console.log('✅ /oynat slash komutu kaydedildi.');
    } catch (err) {
        console.error('❌ Slash komut kaydedilemedi:', err.message);
    }
}

async function sarkiCal(interaction, sorgu) {
    const voiceChannel = interaction.member?.voice?.channel;
    if (!voiceChannel) {
        return interaction.editReply('❌ Sarki calmak icin once bir **ses kanalina** girmen gerekiyor.');
    }

    let videoBilgi = null;

    if (play.yt_validate(sorgu) === 'video') {
        const info = await play.video_info(sorgu).catch(() => null);
        if (info && info.video_details) {
            videoBilgi = {
                title: info.video_details.title,
                url: info.video_details.url,
                duration: info.video_details.durationRaw
            };
        }
    } else {
        const arananlar = await play.search(sorgu, { limit: 1 }).catch(() => []);
        if (arananlar && arananlar.length > 0) {
            videoBilgi = {
                title: arananlar[0].title,
                url: arananlar[0].url,
                duration: arananlar[0].durationRaw
            };
        }
    }

    if (!videoBilgi) {
        return interaction.editReply(`❌ **"${sorgu}"** icin sonuc bulunamadi.`);
    }

    let durum = muzikOynaticilar.get(interaction.guild.id);

    if (!durum) {
        const connection = joinVoiceChannel({
            channelId: voiceChannel.id,
            guildId: interaction.guild.id,
            adapterCreator: interaction.guild.voiceAdapterCreator,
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
            siradakiSarkiyiCal(interaction.guild.id);
        });

        player.on('error', (err) => {
            console.error('❌ Ses oynatici hatasi:', err.message);
            siradakiSarkiyiCal(interaction.guild.id);
        });

        muzikOynaticilar.set(interaction.guild.id, durum);
    } else if (durum.connection.joinConfig.channelId !== voiceChannel.id) {
        joinVoiceChannel({
            channelId: voiceChannel.id,
            guildId: interaction.guild.id,
            adapterCreator: interaction.guild.voiceAdapterCreator,
            selfMute: false,
            selfDeaf: true
        });
    }

    durum.kuyruk.push(videoBilgi);

    if (!durum.aktif) {
        await siradakiSarkiyiCal(interaction.guild.id);
        return interaction.editReply(
            `🎶 **Oynatiliyor:** [${videoBilgi.title}](${videoBilgi.url})${videoBilgi.duration ? ` (\`${videoBilgi.duration}\`)` : ''}`
        );
    }

    return interaction.editReply(
        `➕ **Kuyruga Eklendi:** [${videoBilgi.title}](${videoBilgi.url})${videoBilgi.duration ? ` (\`${videoBilgi.duration}\`)` : ''}`
    );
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
        const stream = await play.stream(sonraki.url);
        const resource = createAudioResource(stream.stream, {
            inputType: stream.type
        });
        durum.player.play(resource);
    } catch (err) {
        console.error('❌ Akis baslatilamadi:', err.message);
        await siradakiSarkiyiCal(guildId);
    }
}

client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;
    if (!message.content.startsWith(CONFIG.PREFIX)) return;

    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        return message.reply('❌ Bu komutlari sadece **Yoneticiler** kullanabilir.');
    }

    const args = message.content.slice(CONFIG.PREFIX.length).trim().split(/ +/);
    const command = args.shift()?.toLowerCase();
    const icerik = args.join(' ').trim();

    if (command !== 'klandm' && command !== 'topludm') return;

    if (!icerik) {
        return message.reply(
