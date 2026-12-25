#!/bin/bash
# Give this file as the "Initialization script" when creating the Oracle Cloud server.
# It installs the CRM on first boot. Progress: /var/log/cloud-init-output.log
# Full guide: docs/oracle-cloud-setup.md
set -eu
export HOME=/root
apt-get update
apt-get install -y git curl openssl cron
git clone https://github.com/shady11/crm-dev.git /opt/crm
/opt/crm/deploy/setup.sh
