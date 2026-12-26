# Mwongozo wa Google Drive Replication Backup (24/7 bila browser)

Script ya `replicate_to_gdrive.sh` inasawazisha data za Nexus POS kutoka Contabo VPS kwenda Google Drive yako **moja kwa moja kila dakika 5** hata ukiwa umefunga browser au haupo mtandaoni.

## Kinachohifadhiwa kwenye Google Drive (`NexusPOS_Replication/`)
- `live/tenants/` — Data zote za kila mmiliki wa biashara (`tenants/*/db_*.json`)
- `live/uploads/` — Picha za bidhaa na mafaili yaliyopakiwa (`public/uploads/`)
- `live/config/` — Mipangilio ya biashara na historia (`nexus_settings.json`, `dalipay_transactions.json`, `visitor_analytics.json`, `db_*.json`)
- `backups/` — Nakala za MySQL zilizobanwa (`.sql.gz`)
- `latest/nexus_pos_latest.sql.gz` — Nakala ya mwisho kabisa ya MySQL kwa ajili ya kurejesha haraka

> Kwa sababu za kiusalama, faili za siri kama `.env` na `.session_secret` **hazipakiwi** kwenye Google Drive.

---

## Hatua za Kusanidi Kwenye Contabo VPS

### 1. Vuta update mpya kutoka GitHub
```bash
cd /var/www/nexus-pos && ./update_vps.sh
```

### 2. Sakinisha `rclone`
```bash
cd /var/www/nexus-pos && chmod +x replicate_to_gdrive.sh && ./replicate_to_gdrive.sh --setup
```

### 3. Unganisha akaunti yako ya Google Drive (`harvesttechnology25@gmail.com`)
Endesha kwenye VPS:
```bash
rclone config
```
Fuata hatua hizi:
- `n` (New remote)
- **name**: `gdrive`
- **Storage**: `drive` (Google Drive)
- **client_id / client_secret**: bonyeza `Enter` kuacha wazi
- **scope**: `1` (Full access all files)
- **service_account_file**: `Enter`
- **Edit advanced config**: `n`
- **Use auto config?**: **`n`** (kwa sababu VPS haina browser)
- Kwenye **kompyuta yako ya nyumbani** (yenye browser), sakinisha `rclone` kisha endesha amri itakayoonyeshwa (`rclone authorize "drive"`), ingia na akaunti yako ya Google, nakili **token** itakayoonekana, kisha ibandike kwenye terminal ya VPS.
- Malizia kwa `n` (si Shared Drive), `y` (Keep remote), na `q` (Quit).

### 4. Washa Cron Job (24/7) na fanya replication ya kwanza
```bash
cd /var/www/nexus-pos && ./replicate_to_gdrive.sh --setup
```

---

## Amri za Kukagua / Kutumia Baadaye
- **Angalia hali na log ya mwisho:**
  ```bash
  ./replicate_to_gdrive.sh --status
  ```
- **Chukua MySQL dump na pakia Google Drive sasa hivi:**
  ```bash
  ./replicate_to_gdrive.sh --force-db
  ```
- **Badilisha muda wa MySQL dump au cron (hiari ndani ya `.env`):**
  ```env
  GDRIVE_RCLONE_REMOTE=gdrive
  GDRIVE_REMOTE_FOLDER=NexusPOS_Replication
  GDRIVE_MYSQL_DUMP_INTERVAL_MINS=30
  GDRIVE_CRON_INTERVAL_MINS=5
  ```
