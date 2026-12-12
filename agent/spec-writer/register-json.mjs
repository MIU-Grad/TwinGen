// node --import ./agent/spec-writer/register-json.mjs <script>: see json-hook.mjs.
import { register } from 'node:module';

register('./json-hook.mjs', import.meta.url);
