# Free server on Oracle Cloud — setup

Runs the whole CRM on one Oracle Cloud **Always Free** server, with HTTPS and
daily backups. Always Free covers 2 ARM cores, 12 GB of memory and 200 GB of
disk ([limits](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)).

## Before you rely on it

- **Oracle can take back an idle server.** It counts as idle when, over 7 days,
  processor (95th percentile), network and memory use are all under 20%. A CRM
  with few users can fit that. Keep backups off the server (step 5).
- **There is no uptime guarantee or support** on the free tier.

## 1. Account

Sign up at [oracle.com/cloud/free](https://www.oracle.com/cloud/free/).

- Verification needs a credit card, or a debit card that works like one.
  Prepaid, virtual and single-use cards are refused. A temporary hold may
  appear on the card.
- Choose the **home region** with care: free servers can only be created there.
  Pick one close to your users.

## 2. Network

Create it before the server: the server form can't give a public address to a
network that doesn't exist yet.

1. **Networking → Virtual cloud networks → Actions → Start VCN Wizard →
   Create VCN with Internet Connectivity**. Any name, defaults for the rest.
2. Open the new network → **Security → Default Security List → Add Ingress
   Rules**, one rule with source CIDR `0.0.0.0/0`, protocol TCP, destination
   port range `80,443`. Leave **Stateless** off.

The server's own firewall needs no change: Docker opens these two ports itself.

## 3. Server

**Compute → Instances → Create instance**, then:

| Section | Choose |
| --- | --- |
| Image | Change image → Ubuntu → **Canonical Ubuntu 24.04** |
| Shape | Change shape → Virtual machine → Ampere → **VM.Standard.A1.Flex**, 2 OCPUs, 12 GB |
| Advanced options → Management → Initialization script | the file [`deploy/oracle-cloud-init.sh`](../deploy/oracle-cloud-init.sh) |
| Networking | The network from step 2, its **public** subnet, assign a public IPv4 address |
| SSH keys | Generate a key pair for me → **Save private key**. It can't be downloaded later. |
| Boot volume | Custom size, 100 GB |

"Out of capacity" means the region has no free servers right now. It can last
for days in busy regions such as Mumbai. Try another availability domain or
1 OCPU with 6 GB, or try again later.

## 4. First sign-in

The server installs the CRM by itself on first boot, which takes roughly 10–20
minutes. Then connect with the key from step 3 and create your account:

```bash
ssh -i <private key file> ubuntu@<public IP>

sudo tail -f /var/log/cloud-init-output.log    # ends with the CRM's address
cd /opt/crm
sudo ./deploy/crm.sh exec api npm run provision:super-admin -- \
  --email you@example.com --name "Your Name"
```

The last command prints a password once. The address looks like
`https://203-0-113-7.sslip.io`. Create companies from inside the CRM.

**A better address.** `sslip.io` is shared by many people, so its certificates
can hit a limit. For anything beyond a first look, use your own domain or a
free name from [duckdns.org](https://www.duckdns.org). Point it at the server's
public IP, then:

```bash
sudo ./deploy/setup.sh your-name.duckdns.org
```

## 5. Backups

Every night at 03:00 Bishkek time the database and uploaded documents are saved
to `/var/backups/crm`, and kept for 14 days. That copy is lost together with the
server, so also send it to Oracle's free storage (20 GB):

1. **Storage → Buckets → Create bucket**. Keep it private.
2. In the bucket: **Management → Pre-authenticated requests → Create**. Target
   **Bucket**, access **Permit object writes**, and an expiry date years ahead
   (the default is one week, after which uploads stop).
3. Copy the URL (it is shown once) into `/opt/crm/.env.prod`:
   `BACKUP_UPLOAD_URL=https://...`
4. Test it: `sudo ./deploy/backup.sh` should end with "Uploaded".

Nothing deletes old copies from the bucket: remove them now and then, or add a
lifecycle rule. The bucket is in the same Oracle account, so for real client
data also download a copy to your own computer regularly.

Keep a copy of `/opt/crm/.env.prod` somewhere safe too. Backups don't include
it, and without its `JWT_SECRET` saved integration tokens can't be read.

To put a backup back: `sudo ./deploy/restore.sh /var/backups/crm/<file>`. It
replaces all current data.

## Everyday commands

Run from `/opt/crm`:

```bash
sudo ./deploy/update.sh             # back up, then install the latest version
sudo ./deploy/crm.sh ps             # what is running
sudo ./deploy/crm.sh logs -f api    # API log
```

Settings such as email and WhatsApp go in `.env.prod`; apply them with
`sudo ./deploy/setup.sh`.

To install every merged pull request by itself, turn on automatic updates:

```bash
sudo ./deploy/auto-update.sh on     # "off" to stop
```

The server then looks for a new version every 5 minutes and installs it once
all its GitHub checks have passed, with a backup first. The log is
`/var/log/crm-auto-update.log`.
