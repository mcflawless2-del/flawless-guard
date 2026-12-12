const http = require('http');
const {
    Client,
    GatewayIntentBits,
    EmbedBuilder,
    PermissionsBitField,
    AuditLogEvent
} = require('discord.js');

const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Flawless Guard & DM bot aktif!');
}).listen(PORT, () => {
    console.log(`🌐 Web sunucusu aktif (${PORT}).`);
});

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildModeration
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

const GUARD_CONFIG = {
    LOG_KANALI_ID: '', // İsteğe bağlı: koruma log kanalının ID'si
    GUVENLI_KULLANICILAR: [], // Korumadan muaf tutulacak kullanıcı ID'leri
    GUVENLI_ROLLER: [], // Korumadan muaf tutulacak rol ID'leri
    LIMITLER: {
        KANAL_SILME_BAN_LIMITI: 2, // 2 kanal silindiğinde ban
        ROL_SILME_BAN_LIMITI: 2, // 2 rol silindiğinde ban
        BAN_LIMITI: 2, // 2 kişiyi banladığında ban
        KICK_LIMITI: 2, // 2 kişiyi attığında ban
        SURE_MS: 20000 // 20 saniye içindeki işlemler sayılır
    }
};

const islemSayaclari = new Map();
let hazirOldu = false;

function bekle(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function guvenliMi(guild, memberId) {
    if (!guild || !memberId) return true;
    if (memberId === guild.ownerId) return true;
    if (client.user && memberId === client.user.id) return true;
    if (GUARD_CONFIG.GUVENLI_KULLANICILAR.includes(memberId)) return true;

    const member = guild.members.cache.get(memberId);
    if (!member) return false;

    return member.roles.cache.some(role => GUARD_CONFIG.GUVENLI_ROLLER.includes(role.id));
}

function sayacArtir(guildId, userId, anahtar, sureMs = GUARD_CONFIG.LIMITLER.SURE_MS) {
    const key = `${guildId}:${userId}:${anahtar}`;
    const simdi = Date.now();
    const kayitlar = (islemSayaclari.get(key) || []).filter(zaman => simdi - zaman < sureMs);
    kayitlar.push(simdi);
    islemSayaclari.set(key, kayitlar);
    return kayitlar.length;
}

function sayacSifirla(guildId, userId, anahtar) {
    const key = `${guildId}:${userId}:${anahtar}`;
    islemSayaclari.delete(key);
}

async function logGonder(guild, baslik, aciklama, renk = '#B91C1C') {
    if (!GUARD_CONFIG.LOG_KANALI_ID) {
        console.log(`[GUARD] ${baslik}: ${aciklama}`);
        return;
    }

    const kanal = guild.channels.cache.get(GUARD_CONFIG.LOG_KANALI_ID)
        || await guild.channels.fetch(GUARD_CONFIG.LOG_KANALI_ID).catch(() => null);

    if (!kanal || !kanal.isTextBased()) return;

    const embed = new EmbedBuilder()
        .setColor(renk)
        .setTitle(`🛡️ Flawless Guard | ${baslik}`)
        .setDescription(aciklama)
        .setTimestamp();

    await kanal.send({ embeds: [embed] }).catch(() => {});
}

async function banAt(guild, userId, sebep) {
    if (guvenliMi(guild, userId)) return false;

    const member = guild.members.cache.get(userId)
        || await guild.members.fetch(userId).catch(() => null);

    if (!member) return false;

    try {
        if (member.bannable) {
            await member.ban({ reason: `Flawless Guard: ${sebep}` });
            return true;
        }
    } catch (err) {
        console.error('❌ Ban uygulanırken hata:', err.message);
    }

    return false;
}

async function sonDenetimKaydi(guild, tur, hedefId = null) {
    try {
        const logs = await guild.fetchAuditLogs({ type: tur, limit: 5 });
        const simdi = Date.now();

        for (const [, entry] of logs.entries) {
            if (simdi - entry.createdTimestamp > 7000) continue;
            if (hedefId && entry.targetId && entry.targetId !== hedefId) continue;
            if (entry.executor) return entry.executor;
        }
    } catch (err) {
        console.error('❌ Denetim kaydı okunamadı:', err.message);
    }

    return null;
}

// 2 kanal silindiğinde ban
client.on('channelDelete', async (channel) => {
    if (!channel.guild) return;

    const yapan = await sonDenetimKaydi(channel.guild, AuditLogEvent.ChannelDelete, channel.id);
    if (!yapan || guvenliMi(channel.guild, yapan.id)) return;

    const adet = sayacArtir(channel.guild.id, yapan.id, 'channel_delete');
    if (adet >= GUARD_CONFIG.LIMITLER.KANAL_SILME_BAN_LIMITI) {
        sayacSifirla(channel.guild.id, yapan.id, 'channel_delete');
        const banlandi = await banAt(channel.guild, yapan.id, '2 kanal silme limiti aşıldı');

        await logGonder(
            channel.guild,
            'Kanal Silme Koruması (Ban)',
            `**Yetkili:** <@${yapan.id}> (\`${yapan.tag}\`)\n**Son Silinen Kanal:** \`#${channel.name}\`\n**Limit:** 2 Kanal\n**Sonuç:** ${banlandi ? 'Kullanıcı sunucudan yasaklandı (Ban)' : 'Bot rolü yetkisiz olduğu için ban atılamadı'}`
        );
    }
});

// 2 rol silindiğinde ban
client.on('roleDelete', async (role) => {
    if (!role.guild) return;

    const yapan = await sonDenetimKaydi(role.guild, AuditLogEvent.RoleDelete, role.id);
    if (!yapan || guvenliMi(role.guild, yapan.id)) return;

    const adet = sayacArtir(role.guild.id, yapan.id, 'role_delete');
    if (adet >= GUARD_CONFIG.LIMITLER.ROL_SILME_BAN_LIMITI) {
        sayacSifirla(role.guild.id, yapan.id, 'role_delete');
        const banlandi = await banAt(role.guild, yapan.id, '2 rol silme limiti aşıldı');

        await logGonder(
            role.guild,
            'Rol Silme Koruması (Ban)',
            `**Yetkili:** <@${yapan.id}> (\`${yapan.tag}\`)\n**Son Silinen Rol:** \`${role.name}\`\n**Limit:** 2 Rol\n**Sonuç:** ${banlandi ? 'Kullanıcı sunucudan yasaklandı (Ban)' : 'Bot rolü yetkisiz olduğu için ban atılamadı'}`
        );
    }
});

// 2 kişiyi banladığında ban
client.on('guildBanAdd', async (ban) => {
    const yapan = await sonDenetimKaydi(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    if (!yapan || guvenliMi(ban.guild, yapan.id)) return;
    if (yapan.id === ban.user.id) return;

    const adet = sayacArtir(ban.guild.id, yapan.id, 'member_ban');
    if (adet >= GUARD_CONFIG.LIMITLER.BAN_LIMITI) {
        sayacSifirla(ban.guild.id, yapan.id, 'member_ban');
        const banlandi = await banAt(ban.guild, yapan.id, '2 kişiyi yasaklama (ban) limiti aşıldı');

        await logGonder(
            ban.guild,
            'Toplu Ban Koruması (Ban)',
            `**Yetkili:** <@${yapan.id}> (\`${yapan.tag}\`)\n**Son Banlanan:** \`${ban.user.tag}\`\n**Limit:** 2 Ban\n**Sonuç:** ${banlandi ? 'Kullanıcı sunucudan yasaklandı (Ban)' : 'Bot rolü yetkisiz olduğu için ban atılamadı'}`
        );
    }
});

// 2 kişiyi sunucudan attığında (kick) ban
client.on('guildMemberRemove', async (member) => {
    if (!member.guild) return;

    const yapan = await sonDenetimKaydi(member.guild, AuditLogEvent.MemberKick, member.id);
    if (!yapan || guvenliMi(member.guild, yapan.id)) return;
    if (yapan.id === member.id) return;

    const adet = sayacArtir(member.guild.id, yapan.id, 'member_kick');
    if (adet >= GUARD_CONFIG.LIMITLER.KICK_LIMITI) {
        sayacSifirla(member.guild.id, yapan.id, 'member_kick');
        const banlandi = await banAt(member.guild, yapan.id, '2 kişiyi sunucudan atma (kick) limiti aşıldı');

        await logGonder(
            member.guild,
            'Toplu Kick Koruması (Ban)',
            `**Yetkili:** <@${yapan.id}> (\`${yapan.tag}\`)\n**Son Atılan:** \`${member.user.tag}\`\n**Limit:** 2 Kick\n**Sonuç:** ${banlandi ? 'Kullanıcı sunucudan yasaklandı (Ban)' : 'Bot rolü yetkisiz olduğu için ban atılamadı'}`
        );
    }
});

// !klandm ve !topludm komutları
client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;
    if (!message.content.startsWith(CONFIG.PREFIX)) return;

    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        return message.reply('❌ Bu komutları sadece **Yöneticiler** kullanabilir.');
    }

    const args = message.content.slice(CONFIG.PREFIX.length).trim().split(/ +/);
    const command = args.shift()?.toLowerCase();
    const icerik = args.join(' ').trim();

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

function botHazir() {
    if (hazirOldu) return;
    hazirOldu = true;
    console.log(`✅ ${client.user.tag} aktif! Flawless Guard ve DM komutları hazır.`);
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
