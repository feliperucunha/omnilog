FROM public.ecr.aws/docker/library/node:20-bookworm AS builder

RUN corepack enable && corepack prepare pnpm@9.14.2 --activate

WORKDIR /app

ENV CI=true

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json .nvmrc ./
COPY scripts ./scripts
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/android/package.json ./apps/android/package.json
COPY packages/shared/package.json ./packages/shared/package.json

RUN pnpm install --prod --frozen-lockfile

COPY . .

RUN pnpm run heroku-build

FROM public.ecr.aws/docker/library/node:20-bookworm AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8000

COPY --from=builder /app ./

EXPOSE 8000

CMD ["node", "apps/api/dist/index.js"]
