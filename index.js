const http = require('http');
const {
    Client,
    GatewayIntentBits,
    EmbedBuilder,
    PermissionsBitField,
    ChannelType,
    REST,
    Routes,
    SlashCommandBuilder
} = require('discord.js');
const { joinVoiceChannel, getVoiceConnection } = require('@discordjs/voice');

const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Flawless AFK, DM ve /oynat bot aktif!');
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

client.on('voiceStateUpdate', (oldState, newState) => {
    if (newState.member && newState.member.id === client.user.id) {
        const connection = getVoiceConnection(newState.guild.id);
        if (!newState.channelId || (newState.channelId !== CONFIG.SES_KANALI_ID && !connection)) {
            setTimeout(() => seseBaglan(newState.guild), 2000);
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
            return message.reply('❌ Şarkı adı veya bağlantı yazmalısın. Örnek: `!oynat şarkı adı`');
        }
        return message.reply(`🎶 **${icerik}** için arama/oynatma isteği alındı.`);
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
    if (!interaction.isChatInputCommand() || !interaction.guild) return;

    if (interaction.commandName === 'oynat') {
        const aramaMetni = interaction.options.getString('arama', true).trim();
        await interaction.reply({
            content: `🎶 **${aramaMetni}** için arama/oynatma isteği alındı.`
        });
    }
});

async function botHazir() {
    if (hazirOldu) return;
    hazirOldu = true;
    console.log(`✅ ${client.user.tag} aktif! 7/24 AFK, DM ve /oynat komutları hazır.`);
    await slashKomutlariKaydet(client);

    for (const [, guild] of client.guilds.cache) {
        seseBaglan(guild);
    }
}

client.once('ready', botHazir);
client.once('clientReady', botHazir);

client.on('error', (err) => {
    console.error('❌ Discord Client Hatası:', err);
});

process.on('unhandledRejection', (err) => {
    console.error('❌ İşlenmeyen Hata:', err);
});

const BOT_TOKEN = process.env.BOT_TOKEN;

console.log('⏳ Discord girişi başlatılıyor...');
client.login(BOT_TOKEN).catch(err => {
    console.error('❌ Discord giriş hatası:', err.message);
});
