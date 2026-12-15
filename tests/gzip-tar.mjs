import { gzipSync } from 'node:zlib'

/**
 * Build a minimal ustar archive wrapped in gzip for tests, with every file under
 * one top-level directory to mirror GitHub's repository tarballs.
 * @param {Record<string, string | Buffer>} files - repository-relative path to file contents.
 * @param {string} [root] - top-level directory name inside the archive.
 * @returns {Buffer} gzip-compressed tar.
 */
export function makeTarGz(files, root = 'aesthetic-main/') {
  const blocks = []
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
    const header = Buffer.alloc(512)
    header.write(`${root}${name}`, 0, 100, 'utf8')
    header.write('0000644\0', 100, 8, 'ascii')
    header.write('0000000\0', 108, 8, 'ascii')
    header.write('0000000\0', 116, 8, 'ascii')
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii')
    header.write('00000000000\0', 136, 12, 'ascii')
    header.write('0', 156, 1, 'ascii')
    header.write('ustar\0', 257, 6, 'ascii')
    header.write('00', 263, 2, 'ascii')
    blocks.push(header)
    blocks.push(data)
    const padding = (512 - (data.length % 512)) % 512
    if (padding > 0) blocks.push(Buffer.alloc(padding))
  }
  blocks.push(Buffer.alloc(1024))
  return gzipSync(Buffer.concat(blocks))
}
