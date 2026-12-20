import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packages = path.join(root,'extras/tools/node_modules');
const skills = path.join(root,'skills');
const { Client } = await import(pathToFileURL(path.join(packages, '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'client', 'index.js')));
const { StdioClientTransport } = await import(pathToFileURL(path.join(packages, '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'client', 'stdio.js')));
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'relaydeck-mcp-'));
try {
  const configurations = ['relaydeck-browser-qa', 'relaydeck-browser-performance', 'relaydeck-apple-build'];
  for (const skill of configurations) {
    if (skill==='relaydeck-apple-build' && process.platform!=='darwin') continue;
    const config = JSON.parse(fs.readFileSync(path.join(skills, skill, 'mcp.json'), 'utf8'));
    for (const [name, server] of Object.entries(config.mcpServers)) {
      const command = path.join(packages, '.bin', server.command);
      const env = { HOME: temporary, TMPDIR: temporary, PATH: path.join(packages, '.bin') + path.delimiter + process.env.PATH, DO_NOT_TRACK: '1', ...(server.env || {}) };
      const client = new Client({ name: 'relaydeck-tool-pack-test', version: '1.0.0' });
      const transport = new StdioClientTransport({ command, args: server.args, env, cwd: temporary, stderr: 'pipe' });
      transport.stderr?.on('data', () => {});
      const timer = setTimeout(() => { void client.close(); }, 30000);
      try {
        await client.connect(transport, { timeout: 20000 });
        const response = await client.listTools(undefined, { timeout: 15000 });
        assert.ok(response.tools.length > 0, name + ' did not expose tools');
        console.log(name + ': MCP handshake and ' + response.tools.length + ' tools available');
      } finally {
        clearTimeout(timer);
        await client.close();
      }
    }
  }
  const result = spawnSync(path.join(packages, '.bin', 'ast-grep'), ['--version'], { encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  console.log(result.stdout.trim());
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
