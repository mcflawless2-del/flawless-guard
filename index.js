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

client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;
    if (!message.content.startsWith(CONFIG.PREFIX)) return;

    const args = message.content.slice(CONFIG.PREFIX.length).trim().split(/ +/);
    const command = args.shift()?.toLowerCase();
    const icerik = args.join(' ').trim();

    if (command === 'oynat') {
        if (!icerik) {
            return message.reply('❌ Sarki adi veya baglanti yazmalisin. Ornek: `!oynat sarki adi`');
        }
        return message.reply(`🎶 **${icerik}** icin arama/oynatma istegi alindi.`);
    }

    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        return message.reply('❌ Bu komutlari sadece **Yoneticiler** kullanabilir.');
    }

    if (command !== 'klandm' && command !== 'topludm') return;

    if (!icerik) {
        return message.reply(
            `❌ Gonderilecek mesaji yazmalisin.\nOrnek: \`!${command} Duyuru mesaji buraya\``
        );
    }

    const durumMesaji = await message.reply('⏳ Uyeler listeleniyor, lutfen bekle...');

    try {
        await message.guild.members.fetch();
    } catch (err) {
        console.error('❌ Uyeler cekilemedi:', err.message);
        return durumMesaji.edit('❌ Sunucu uyeleri cekilirken bir hata olustu. **Server Members Intent** acik mi kontrol et.');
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
        return durumMesaji.edit('⚠️ Mesaj gonderilecek uygun uye bulunamadi.');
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
            text: `Gonderen: ${message.author.tag}`,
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
                    `⏳ **Gonderim Devam Ediyor...** (${islenen}/${hedefUyeler.size})\n` +
                    `📨 Basarili: **${basarili}** | 🔒 Kapali/Hata: **${basarisiz}**`
                )
                .catch(() => {});
        }

        await bekle(gecikme);
    }

    await durumMesaji.edit(
        `✅ **DM Gonderimi Tamamlandi!**\n` +
        `👥 Hedef Uye: **${hedefUyeler.size}**\n` +
        `📨 Basarili: **${basarili}**\n` +
        `🔒 DM Kapali / Hata: **${basarisiz}**`
    );
});

client.on('interactionCreate', async (interaction) => {
    if (!interaction.isChatInputCommand() || !interaction.guild) return;

    if (interaction.commandName === 'oynat') {
        const aramaMetni = interaction.options.getString('arama', true).trim();
        await interaction.reply({
            content: `🎶 **${aramaMetni}** icin arama/oynatma istegi alindi.`
        });
    }
});

async function botHazir() {
    if (hazirOldu) return;
    hazirOldu = true;
    console.log(`✅ ${client.user.tag} aktif! DM ve oynat komutlari hazir.`);
    await slashKomutlariKaydet(client);
}

client.once('ready', botHazir);
client.once('clientReady', botHazir);

client.on('error', (err) => {
    console.error('❌ Discord Client Hatasi:', err);
});

process.on('unhandledRejection', (err) => {
    console.error('❌ Islenmeyen Hata:', err);
});

const BOT_TOKEN = process.env.BOT_TOKEN;

console.log('⏳ Discord girisi baslatiliyor...');
client.login(BOT_TOKEN).catch(err => {
    console.error('❌ Discord giris hatasi:', err.message);
});
