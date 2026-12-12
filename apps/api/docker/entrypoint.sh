#!/bin/sh
set -e

# Pending migrations are applied before the API starts, so a new image and
# its schema always go out together.
npx prisma migrate deploy

exec "$@"
