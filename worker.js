// Cloudflare Workers entry point. Static files in public/ are served by the assets binding.
import { handleApi } from './src/api.js';
import { complete } from './src/catalog.js';
import { lookup, lookupBnf, readStoryGraph, searchBooks } from './src/lookup.js';

export default {
  fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    return handleApi(request, {
      db: env.DB,
      invite: env.INVITE_CODE,
      address: request.headers.get('cf-connecting-ip') ?? 'unknown',
      allow: async (kind, key) => (await (kind === 'auth' ? env.AUTH_LIMIT : env.LOOKUP_LIMIT).limit({ key })).success,
      lookup: (isbns) => lookup(isbns, { googleKey: env.GOOGLE_BOOKS_KEY }),
      search: (text, lang) => searchBooks(text, { lang, googleKey: env.GOOGLE_BOOKS_KEY }),
      storyGraph: readStoryGraph,
    });
  },

  // Runs at the times under [triggers] in wrangler.toml.
  async scheduled(event, env) {
    const done = await complete({ db: env.DB, lookup: (isbns) => lookup(isbns, { googleKey: env.GOOGLE_BOOKS_KEY }), lookupBnf });
    console.log(`Nightly job: searched for ${done.searched} ISBNs, completed ${done.completed} books.`);
  },
};
