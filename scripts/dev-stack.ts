// `pnpm dev:stack`: Base fork (base-anvil) + the privacy checkout + ASP postman + merchant server. Ctrl-C stops everything.
import { run, startStack } from './stack.ts';
run(() => startStack());
