import test from 'node:test'
import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BlobReader, TextWriter, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js/index-native.js'
import { LocalPresentations } from './local-presentations.mjs'
import { exportPptx } from '../src/pptxExport.js'
import { newLayer, newProject, parseProject } from '../src/project.js'

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))
function near(actual, expected, tolerance = 0.001) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${actual} to be within ${tolerance} of ${expected}`)
}

for (const [kind, width, height] of [['wide', 12192000, 6858000], ['standard', 9144000, 6858000]]) {
  test(`PowerPoint ${kind} fixture preserves editable text, crop, layout and embedded video through re-export`, async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'no-ppt-powerpoint-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    const disk = new LocalPresentations(root)
    const fixture = path.join(fixtures, `fidelity-${kind}.pptx`)
    const original = new ZipReader(new BlobReader(await openAsBlob(fixture)))
    t.after(() => original.close())
    const originalEntries = await original.getEntries()
    const originalMedia = async suffix => originalEntries.find(entry => entry.filename.startsWith('ppt/media/') &&
      entry.filename.endsWith(suffix)).getData(new Uint8ArrayWriter())
    const originalPng = await originalMedia('.png')
    const originalMp4 = await originalMedia('.mp4')

    const imported = await disk.write(() => disk.importPowerPoint(fixture, 'Fidelity.pptx'))
    const { project } = imported
    const [first, second] = project.slides
    const [text, image, video, group1, group2] = first.layers
    assert.equal(project.name, 'Fidelity')
    assert.deepEqual(project.pptxSize, { width, height })
    near(project.aspect, width / height)
    assert.equal(first.background, '#e0e8f0')
    assert.deepEqual(first.layers.map(layer => layer.type), ['text', 'image', 'video', 'image', 'image'])
    assert.equal(text.text, 'Hello & 世界\nSecond line')
    assert.equal(text.align, 'center')
    assert.equal(text.anchor, 'middle')
    near(text.insets.left, 182880 * 1600 / width)
    const [latin, chinese] = text.paragraphs[0].runs
    assert.deepEqual([latin.text, latin.font, latin.weight, latin.color], ['Hello & ', 'Arial', 700, '#123456'])
    assert.deepEqual([chinese.text, chinese.font, chinese.italic, chinese.color], ['世界', 'Noto Sans CJK SC', true, '#904020'])
    near(chinese.size, 27 * 12700 * 1600 / width)
    near(image.x, 914400 * 100 / width)
    near(image.y, 2.75 / 7.5 * 100)
    near(image.w, 3 * 914400 * 100 / width)
    near(image.h, 30)
    near(image.rotation, 13)
    assert.equal(image.flipX, true)
    assert.deepEqual(image.crop, { left: .09, top: .15, right: .25, bottom: .03 })
    near(group1.rotation, 90)
    near(group2.rotation, 90)
    near(group1.x, group2.x)
    near(group2.y - group1.y, 100 / 7.5)
    assert.equal(second.layers[0].text, 'Inherited title')
    assert.equal(second.layers[0].label, 'Title')
    near(second.layers[0].x, 457200 * 100 / width)
    assert.equal(video.poster, image.src)
    near(video.y, 100 / 3)
    const localFile = src => path.join(root, src.replace('/presentations/', ''))
    assert.deepEqual(new Uint8Array(await readFile(localFile(image.src))), originalPng)
    assert.deepEqual(new Uint8Array(await readFile(localFile(video.src))), originalMp4)
    assert.deepEqual((await disk.list()).decks[0].project, JSON.parse(JSON.stringify({ ...project, previews: {} })))
    assert.deepEqual(parseProject(project).pptxSize, { width, height })

    text.paragraphs[0].runs[1].text = '東京'
    text.text = 'Hello & 東京\nSecond line'
    image.mask = 'ellipse'
    video.crop = { left: .1, top: .05, right: .2, bottom: .05 }
    const { blob, warnings } = await exportPptx({ project, readMedia: async (source, type) =>
      openAsBlob(localFile(source), { type: type === 'video' ? 'video/mp4' : 'image/png' }) })
    assert.equal(warnings.length, 0)
    const output = path.join(root, 'output.pptx')
    await writeFile(output, new Uint8Array(await blob.arrayBuffer()))
    const zip = new ZipReader(new BlobReader(blob))
    t.after(() => zip.close())
    const entries = await zip.getEntries()
    const xml = name => entries.find(entry => entry.filename === name).getData(new TextWriter())
    assert.match(await xml('ppt/presentation.xml'), new RegExp(`<p:sldSz cx="${width}" cy="${height}"/>`))
    assert.match(await xml('ppt/slides/slide1.xml'), /<a:r>.*?<a:t>東京<\/a:t><\/a:r>/s)
    assert.match(await xml('ppt/slides/slide1.xml'), /<a:srcRect l="9000" t="15000" r="25000" b="3000"\/>/)
    assert.match(await xml('ppt/slides/slide1.xml'), /<p14:media r:embed="rId\d+"\/>/)
    assert.match(await xml('ppt/slides/_rels/slide1.xml.rels'), /Type="[^"]+\/video" Target="\.\.\/media\/asset\d+\.mp4"/)
    const reopened = await disk.write(() => disk.importPowerPoint(output, 'Reopened.pptx'))
    const [updatedText, updatedImage, updatedVideo] = reopened.project.slides[0].layers
    assert.equal(updatedText.text, text.text)
    assert.equal(updatedText.paragraphs[0].runs[1].font, chinese.font)
    assert.equal(updatedImage.mask, 'ellipse')
    assert.deepEqual(updatedImage.crop, image.crop)
    assert.deepEqual(updatedVideo.crop, video.crop)
    assert.deepEqual(new Uint8Array(await readFile(localFile(updatedVideo.src))), originalMp4)
  })
}

test('native deck export writes a cover crop and failed imports leave the library intact', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'no-ppt-native-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const disk = new LocalPresentations(root)
  const project = newProject()
  project.slides[0].layers = [newLayer('image', { src: 'sample.png', x: 0, y: 0, w: 50, h: 50 })]
  const { blob } = await exportPptx({ project, readMedia: () => new Blob([Uint8Array.of(1)], { type: 'image/png' }),
    mediaDimensions: () => ({ width: 320, height: 90 }) })
  const filename = path.join(root, 'native.pptx')
  await writeFile(filename, new Uint8Array(await blob.arrayBuffer()))
  const imported = await disk.importPowerPoint(filename, 'Native.pptx')
  assert.deepEqual(imported.project.slides[0].layers[0].crop, { left: .25, top: 0, right: .25, bottom: 0 })
  const broken = path.join(root, 'broken.pptx')
  await writeFile(broken, 'not a zip')
  await assert.rejects(disk.importPowerPoint(broken, 'Broken.pptx'))
  assert.deepEqual((await readdir(root)).sort(), ['broken.pptx', 'native', 'native.pptx', 'workspace.json'])
})
