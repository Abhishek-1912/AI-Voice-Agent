# Using Supabase as the database

Supabase is PostgreSQL. The app talks to it directly with `DATABASE_URL`; it does not use Supabase's own API, so no
Supabase API keys are needed anywhere in this product. Never put the database password in chat, email or Git.

## 1. Make the project (you)
1. Create a Supabase project. Choose the **Mumbai (ap-south-1)** region so customer data stays in India.
2. Set a long database password and keep it in your password manager.
3. In the project, open **Connect** and copy the **Session pooler** address (port **5432**). It looks like
   `postgresql://postgres.<project>:<password>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`.
   Add `?sslmode=require` at the end.
   - Use the session pooler, not "Transaction pooler" (port 6543): migrations and the call locks need a normal connection.
   - The "Direct connection" works only over IPv6; many servers have none, so the session pooler is the safe choice.
4. In **Project Settings → Database → SSL Configuration**, download the certificate.
5. In **Project Settings → Data API**, switch the Data API **off**. The app does not use it. (Migration 038 also locks every
   table, so it is safe even if it stays on.)

## 2. Point the app at it
**On your computer** (`frontend/.env.local`, which is not in Git):
```
DATABASE_URL=postgresql://postgres.<project>:<password>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require
DATABASE_CA_FILE=/full/path/to/the-certificate.crt
```
Then create the tables: `corepack pnpm db:setup` (the same command as before) and start the app.

**On the server with Docker:** put the address in `secrets/database_url`, the certificate in `secrets/database_ca.crt`, and start with
```
docker compose -f docker-compose.yml -f docker-compose.supabase.yml up -d --build
```
The database on the server does not start, and the daily backup uses PostgreSQL 17 to match Supabase.

## 3. What was changed in the code
- `db/connection.mjs`: one place that reads the address and the certificate (`DATABASE_CA_FILE`) for the app, migrations and scripts.
- The startup check refuses a Supabase address that uses port 6543 or has no `sslmode`.
- Migration `038_row_security.sql` turns on row security with no policy on every table, so Supabase's public data interface
  sees nothing. A test fails if a later table is added without it.

## 4. Moving what is already in the local database (only if you need it)
Test data usually does not need to move. If it does, make a backup with `scripts/backup.sh` first. Restoring into Supabase is
**not tested**: `scripts/restore.sh` makes a temporary database, which Supabase may not allow. Ask before relying on it,
and try on a new, empty project first.

## 5. Not proven yet
This was tested against a normal PostgreSQL 16 only. The first run against a real Supabase project is the real test:
run the migrations, open the app, sign up, make a call record, and check `/api/health/ready` says `ok`.
