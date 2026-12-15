# 🚀 NEXUS POS - MWONGOZO WA KUWEKA MTANDAONI KWENYE VPS NA MALIPO YA DALIPAY

Huu ni mwongozo kamili wa jinsi ya kurusha huu mfumo mtandaoni kwenye VPS (Virtual Private Server), kuunganisha API za malipo za **DaliPay** (M-Pesa, Tigo Pesa, Airtel Money, HaloPesa) na kuanzisha usajili wa wateja kwa ajili ya kutoza **Subscription ya Kila Mwezi (SaaS)**.

---

## 📌 1. UTANGULIZI NA MUUNDO WA MFUMO (ARCHITECTURE)

Mfumo wetu wa Nexus POS umeundwa ukiwa tayari kwa mazingira ya Cloud & VPS:
- **Frontend**: React 19 SPA iliyojengwa kwa Vite, Tailwind CSS na Lucide Icons.
- **Backend**: Node.js & Express API server (`server.ts`) inayosikiliza port `3000`.
- **Database**: Hifadhi kamili ya **MySQL (XAMPP / Remote VPS MySQL)** pamoja na ulinzi wa JSON Partition Storage (`db_CAR_WASH.json`, `db_RETAIL.json`, nk).
- **Payment Gateway**: **DaliPay API** inayosapoti mitandao ya simu ya Tanzania (Vodacom M-Pesa, Tigo Pesa, Airtel Money, HaloPesa) kwa Push USSD (STK push).
- **Usajili wa Wateja (Self-Registration)**: Ukurasa wa wateja kujisajili moja kwa moja (`RegisterBusinessModal.tsx`) kutoka ukurasa wa Login.

---

## 🏢 2. JINSI YA KUNUNUA NA KUWEKA KWENYE VPS (ONLINE DEPLOYMENT)

### Hatua ya 1: Nunua VPS Inayofaa
Tunapendekeza watoa huduma wafuatao kwa bei nafuu na kasi nzuri Afrika Mashariki:
- **Contabo** (€4.50/mwezi kwa 4 vCPU, 6GB RAM - Inatosha kabisa)
- **DigitalOcean** ($4 au $6 Droplet kwa Ubuntu 24.04 LTS)
- **Hetzner Cloud** (€3.50/mwezi)
- **Linode / Akamai** au **Hostinger VPS**

> **Chagua Mfumo wa Uendeshaji (OS):** `Ubuntu 22.04 LTS` au `Ubuntu 24.04 LTS`.

---

### Hatua ya 2: Unganisha VPS Yako kupitia SSH
Kwenye Terminal au Command Prompt (CMD / PowerShell):
```bash
ssh root@IP_YA_VPS_YAKO
```

---

### Hatua ya 3: Pakia Code GitHub kisha Vuta kwenye Contabo VPS
1. **Kwenye kompyuta yako / mradi huu**, pakia code kwenda GitHub repository yako (`harvesttechnology25-dev/Nexuspos`):
```bash
git remote add origin https://github.com/harvesttechnology25-dev/Nexuspos.git
git branch -M main
git push -u origin main
```
2. **Kwenye Contabo VPS (kupitia SSH)**, vuta code kutoka GitHub:
```bash
sudo apt-get update && sudo apt-get install -y git
sudo mkdir -p /var/www/nexus-pos
sudo chown -R $USER:$USER /var/www/nexus-pos
git clone https://github.com/harvesttechnology25-dev/Nexuspos.git /var/www/nexus-pos
cd /var/www/nexus-pos
```
> *Kama repo ni **Private**, tumia Personal Access Token (PAT) badala ya password au weka SSH Deploy Key kwenye VPS.*

---

### Hatua ya 4: Endesha Script ya Ufungaji Moja kwa Moja (Automated One-Click Setup)
Tumejumuisha script kamili ya `deploy_vps.sh` iliyoandaliwa mahsusi kwa **Contabo VPS (Ubuntu 22.04 / 24.04 LTS)** inayofanya yafuatayo kiotomatiki:
1. Kutengeneza **2GB Swap memory** kama haipo (kuzuia build kukwama)
2. Kusasisha Ubuntu (`apt-get update`) na kusakinisha **Nginx, MySQL Server, Certbot SSL, UFW Firewall**
3. Kusakinisha **Node.js 20 LTS** na **PM2**
4. Kutengeneza database `nexus_pos`, mtumiaji salama wa MySQL, na faili la siri `.env` (`SESSION_SECRET`, `MYSQL_*`) + kusawazisha `mysql_config.json`
5. Kujenga production bundle (`npm run build` -> `dist/` + `dist/server.cjs`)
6. Kusanidi Nginx reverse proxy (ikizima default site) na kuanzisha `nexus-pos` kupitia PM2 masaa 24/7

**Weka domain yako moja kwa moja (`nexuspos.co.tz`):**
```bash
chmod +x deploy_vps.sh update_vps.sh backup_mysql.sh
./deploy_vps.sh nexuspos.co.tz
```

---

### Hatua ya 5: Unganisha Domain na Weka Cheti cha Bure cha SSL (Let's Encrypt)
1. Kwenye Cloudflare / Namecheap / cPanel, hakikisha `A Record` ya `nexuspos.co.tz` (na `www`) inaelekeza kwenye IP ya Contabo VPS yako.
2. Kama hukupitisha domain wakati wa `./deploy_vps.sh`, hariri `/etc/nginx/sites-available/nexus-pos` na hakikisha `server_name nexuspos.co.tz www.nexuspos.co.tz;`, kisha:
```bash
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d nexuspos.co.tz -d www.nexuspos.co.tz
```
Sasa mfumo wako unafanya kazi chini ya **HTTPS** (`https://nexuspos.co.tz`) salama kabisa! Kwa masasisho ya baadaye, tumia `./update_vps.sh`.

---

## 💳 3. UTARATIBU WA MALIPO YA DALIPAY (DALIPAY PAYMENT API)

### DaliPay ni nini?
DaliPay ni gateway ya malipo ya Tanzania inayounganisha:
- 🔴 **Vodacom M-Pesa** (USSD Push / STK push)
- 🔵 **Tigo Pesa** (Yas)
- 🔴 **Airtel Money**
- 🟠 **HaloPesa**
- 💳 **Kadi za Benki (Visa/Mastercard)**

### Jinsi ya Kuweka API Keys za DaliPay kwenye Mfumo:
1. Tembelea **Settings** kwenye mfumo -> **Kifurushi & Leseni ya Mfumo**.
2. Kwenye kisanduku cha **Mipangilio ya API za DaliPay**:
   - **Hali (Environment)**: Chagua `Sandbox` kwa ajili ya majaribio, au `Live` kwa kupokea pesa halisi.
   - **DaliPay API Key**: Weka API Key uliyopewa na DaliPay (k.m. `dp_live_...`).
   - **Merchant ID / App ID**: Weka namba yako ya mfanyabiashara.
   - **Webhook Callback URL**:
     ```
     https://domain-yako.com/api/dalipay/webhook
     ```
     (Iweke hii kwenye DaliPay dashboard yako ili ikipokea malipo, mfumo unafungua subscription papo hapo bila mteja kusubiri!)
3. Bonyeza **Jaribu API (Test)** kuthibitisha muunganisho.

---

## 📅 4. SUBSCRIPTION YA KILA MWEZI & MIFUMO YA BEI

Mfumo una vifurushi vilivyowekwa tayari vinavyojumuisha:
1. **Majaribio ya Siku 14 Bure (14-Day Free Trial)**: Mteja mpya anayejisajili anapewa siku 14 bila malipo kujaribu.
2. **Kifurushi cha Mwezi 1 (Monthly Starter)**: `TZS 30,000` / mwezi.
3. **Kifurushi cha Miezi 3 (Quarterly Pro)**: `TZS 80,000` (Okoa TZS 10,000).
4. **Kifurushi cha Miezi 6 (Semi-Annual)**: `TZS 150,000` (Okoa TZS 30,000).
5. **Kifurushi cha Mwaka 1 (Annual VIP)**: `TZS 280,000` (Okoa TZS 80,000).

### Nini kinatokea Kifurushi kikiisha?
- **License Gate**: Mfumo unafungwa kwa adabu na kuonyesha ukurasa maalum wa malipo.
- Mteja anaingiza namba yake ya simu (M-Pesa, Tigo, Airtel, HaloPesa) na kubonyeza **Lipa Sasa kwa DaliPay**.
- Simu yake inapokea ujumbe wa USSD (STK push) kuweka namba ya siri (PIN).
- Malipo yakishapokelewa, mfumo **unafunguka mara moja** na kuongeza siku 30 (au 365) kiotomatiki!

---

## 📝 5. SEHEMU YA MTEJA KUJISAJILI (CUSTOMER SELF-REGISTRATION)

Kwenye ukurasa wa kuingia (**Login**):
- Kuna kitufe kipya: **"Fungua Akaunti / Sajili Biashara Yako"**.
- Mteja anapitia hatua 3 rahisi:
  1. **Aina ya Biashara**: Anachagua kati ya Osha Gari (Car Wash), Duka la Rejareja / Supermarket, Mkahawa (Restaurant), Duka la Dawa (Pharmacy), Stationery au Vikoba/Mikopo.
  2. **Taarifa za Mmiliki**: Jina kamili, namba ya simu ya malipo, username na password yake.
  3. **Kifurushi**: Anachagua kuanza na Jaribio la Siku 14 Bure au kulipia kifurushi cha mwezi moja kwa moja kwa DaliPay!
- Mfumo unatengeneza duka lake mara moja na kumuwezesha kuingia mara moja.

---

## 🛠️ 6. AMRI MUHIMU ZA KUSIMAMIA MFUMO KWENYE VPS (PM2 CHEATSHEET)

```bash
# Kuangalia hali ya mfumo
pm2 status

# Kuangalia kumbukumbu za mfumo (logs)
pm2 logs nexus-pos

# Kuanzisha upya mfumo baada ya kubadilisha faili
pm2 restart nexus-pos

# Kusimamisha mfumo
pm2 stop nexus-pos

# Kufanya mfumo uwake kiotomatiki VPS ikizimwa na kuwashwa
pm2 save
pm2 startup
```

---

## 🗄️ 7. USIMAMIZI WA MYSQL KWENYE CONTABO VPS (TUNING, MIGRATION & BACKUPS)

Script ya `deploy_vps.sh` inasakinisha **MySQL 8 / MariaDB** kiotomatiki ikiwa imesanidiwa kwa uzalishaji (`/etc/mysql/mysql.conf.d/99-nexus-pos.cnf` yenye `max_allowed_packet = 256M`, `utf8mb4`, na ulinzi wa `bind-address = 127.0.0.1`), inatengeneza mtumiaji salama `nexus_pos` ndani ya `.env` na `mysql_config.json`, na kuweka ratiba ya backup kila siku saa **02:30 usiku** kupitia `cron`.

### Kuhamisha Data kutoka Kompyuta (XAMPP) kwenda Contabo MySQL:
1. Kwenye mfumo wa zamani (XAMPP), pakua faili la `.sql` kupitia **Settings -> MySQL Database Manager -> Pakua Faili ya SQL**.
2. Kwenye Contabo VPS mpya, pakia faili hilo ndani ya **Settings -> MySQL Database Manager -> Pakia Faili ya .SQL** (au endesha kupitia SSH):
```bash
# Mfano wa kurejesha au kuingiza backup kwa mkono:
./backup_mysql.sh --restore njia/ya/backup.sql.gz
```

### Kuchukua Backup ya Haraka Muda Wowote:
```bash
./backup_mysql.sh
# Backups huhifadhiwa kwenye folda la backups/ kwa siku 14
```

---

Hongera! Sasa mfumo wako uko tayari kufanya kazi mtandaoni kama mfumo kamili wa kibiashara (SaaS) unaojiendesha wenyewe kwa ukusanyaji wa mapato ya kila mwezi kupitia DaliPay!
