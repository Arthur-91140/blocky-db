# Le site est construit avant (npm run construire) : ici, rien ne se compile ni ne s'installe.
FROM node:26-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app
COPY LICENSE.md ./
COPY serveur/dist ./serveur
COPY web/dist ./web

USER node
EXPOSE 3010
CMD ["node", "--max-old-space-size=256", "serveur/principal.js"]
