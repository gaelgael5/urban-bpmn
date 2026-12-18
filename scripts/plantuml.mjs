/**
 * PlantUML itself, to check the texts of the PlantUML export (CI and
 * `npm run test:plantuml`): a jar of a pinned version, downloaded from
 * Maven Central, whose SHA-256 is checked before it is ever run.
 *
 *   node scripts/plantuml.mjs    downloads the jar into .cache/plantuml/
 *
 * `checkSyntax(text)` runs `java -jar … -syntax` on one text; Java is
 * required.
 */

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Pinned version of plantuml-mit (MIT licence). */
export const PLANTUML_VERSION = '1.2026.10';

/** SHA-256 of that jar, as published by Maven Central. */
export const PLANTUML_SHA256 = 'b0387a5d8edf062a288017fa1b52aa1774ae6f7e90705194eaecff5ab8b80662';

const NAME = `plantuml-mit-${ PLANTUML_VERSION }.jar`;

export const PLANTUML_URL =
  `https://repo1.maven.org/maven2/net/sourceforge/plantuml/plantuml-mit/${ PLANTUML_VERSION }/${ NAME }`;

/** Where the jar is kept (ignored by git). */
export const PLANTUML_JAR = join(fileURLToPath(new URL('..', import.meta.url)), '.cache', 'plantuml', NAME);

const FETCH_HINT = 'lancez « npm run plantuml:fetch »';

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Downloads the jar unless it is already there with the right
 * fingerprint. A jar whose fingerprint differs is refused: nothing is
 * written, the promise rejects.
 */
export async function fetchPlantuml() {
  if (existsSync(PLANTUML_JAR) && sha256(readFileSync(PLANTUML_JAR)) === PLANTUML_SHA256) {
    return 'déjà présent';
  }

  const response = await fetch(PLANTUML_URL);

  if (!response.ok) {
    throw new Error(`téléchargement de PlantUML refusé (${ response.status }) : ${ PLANTUML_URL }`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = sha256(bytes);

  if (actual !== PLANTUML_SHA256) {
    throw new Error(
      `empreinte SHA-256 de PlantUML inattendue : ${ actual } au lieu de ${ PLANTUML_SHA256 } ; jar refusé`
    );
  }

  mkdirSync(dirname(PLANTUML_JAR), { recursive: true });

  const partial = `${ PLANTUML_JAR }.part`;

  writeFileSync(partial, bytes);
  renameSync(partial, PLANTUML_JAR);

  return 'téléchargé';
}

let ready = false;

/**
 * Checks, once per process, that the jar is there with the right
 * fingerprint and that Java answers; throws a message saying what to
 * do otherwise.
 */
export function assertPlantumlReady() {
  if (ready) {
    return;
  }

  if (!existsSync(PLANTUML_JAR)) {
    throw new Error(`PlantUML ${ PLANTUML_VERSION } absent (${ PLANTUML_JAR }) : ${ FETCH_HINT } (Java requis)`);
  }

  const actual = sha256(readFileSync(PLANTUML_JAR));

  if (actual !== PLANTUML_SHA256) {
    throw new Error(
      `empreinte SHA-256 de ${ PLANTUML_JAR } inattendue : ${ actual } ; ` +
      `supprimez-le puis ${ FETCH_HINT }`
    );
  }

  const java = spawnSync('java', [ '-version' ], { stdio: 'ignore' });

  if (java.error || java.status !== 0) {
    throw new Error('Java introuvable : PlantUML en a besoin (java -version a échoué)');
  }

  ready = true;
}

/**
 * Passes one text to PlantUML (`-syntax`). Resolves to
 * `{ ok: true, type }` — the diagram type PlantUML recognised, e.g.
 * `ACTIVITY` — or to `{ ok: false, line, source, message }` for a
 * syntax error (`line` counts from 1, `source` is that line of the
 * text). Rejects when PlantUML itself cannot run.
 */
export function checkSyntax(text) {
  assertPlantumlReady();

  return new Promise((done, fail) => {
    const child = spawn(
      'java',
      [ '-Djava.awt.headless=true', '-jar', PLANTUML_JAR, '-syntax', '-charset', 'UTF-8' ],
      { stdio: [ 'pipe', 'pipe', 'pipe' ] }
    );

    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.on('error', fail);

    child.on('close', (code) => {
      const [ first = '', second = '', ...rest ] = stdout.trim().split(/\r?\n/);

      if (first === 'ERROR') {
        const index = Number(second);

        done({
          ok: false,
          line: index + 1,
          source: text.split('\n')[index],
          message: rest.join(' ').trim()
        });
      } else if (code === 0 && first) {
        done({ ok: true, type: first });
      } else {
        fail(new Error(`PlantUML n'a pas pu s'exécuter (code ${ code }) : ${ stderr.trim() || stdout.trim() }`));
      }
    });

    child.stdin.end(text, 'utf8');
  });
}

// node scripts/plantuml.mjs: download (CI step and local setup)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fetchPlantuml().then(
    (outcome) => console.log(`PlantUML ${ PLANTUML_VERSION } ${ outcome } : ${ PLANTUML_JAR }`),
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    }
  );
}
