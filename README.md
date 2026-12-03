# No PPT

No PPT is a local React presentation editor. Unpacked presentations live in the repository’s `presentations/` folder. The app reloads these files when it opens and saves edits back to disk. On first run it opens a bundled deck when available, or starts a new presentation in a source-only checkout. If the browser saved the earlier eight-slide starter, the bundled deck can archive it when it upgrades. You can recover the draft with **File → Open archived starter draft**.

## Run locally

If you received `no-ppt-linux.zip`, extract it and serve its `dist` folder locally with Python 3. Open **http://localhost:5173** in a browser.

~~~sh
unzip no-ppt-linux.zip -d no-ppt-linux
python3 -m http.server 5173 --bind 127.0.0.1 --directory no-ppt-linux/dist
~~~

For the source checkout, use Node.js 22.12+ or 20.19+.

~~~sh
npm ci
npm run dev
~~~

Open the address Vite prints. **npm run build** generates a static build in **dist/**. **npm run preview** serves that build locally. The full deck assets stay local and load as needed.

The app accent is defined in **public/no-ppt.config**. Set `accent = #000000` for black or use another hex colour. Refresh the app after saving the file. Rebuild also if you serve the static build.

## Edit and present

- Home lists presentations newest first. Open a presentation from the list, or choose **New presentation** or **Unpack ZIP**. Click the No PPT logo in the editor to return Home.
- Choose a slide from the rail or enter its number below the canvas. Drag thumbnails to reorder them or use the actions below the slide list.
- Select a slide and choose **Add → Add section here** in the Slides rail to start a section at that slide. The **Slide grid** also has **Add section here** and **Rename section**. Drag slides within or between sections and click section headings to collapse them. Double-click a slide in the grid to return to the editor.
- Use **Add** for full-bleed, framed media, text + media, two-up media, or blank layouts. Drop files onto the canvas or fill media frames with uploads and direct links.
- Use the chain-link button beside **Media** to add a YouTube link or a direct video URL. In the editor, hover to play muted and move away to pause. The controls provide play or pause, reset, seeking, and mute. YouTube links show a thumbnail and offer **Open on YouTube** for videos that restrict embedding.
- Double-click text to edit it. Content changes preserve mixed formatting. Select text in the Content field to format a range in bold or italic. The **Deck** tab controls shared title, subtitle, and caption sizes. Use **Text style** on any layer to choose a role or keep its custom formatting.
- The Layers panel always lists **Title**, **Caption**, and **Text**. Use **+** beside a missing layer to add it at the default position. The **Deck** tab controls the shared sizes, including **Body size** for Text.
- Use **Ctrl+C** (or **⌘C**) to copy the selected layers. Switch slides and use **Ctrl+V** (or **⌘V**) to paste. The Layers header also has copy and paste buttons.
- Drag a layer or its resize handles to align with other layers and the slide. Hold Shift while moving a layer to lock it to the dominant drag axis. Hold Alt while dragging to bypass snapping. Use the toolbar or Ctrl+Z and Ctrl+Shift+Z to undo and redo.
- Select a layer to see its frame and resize handles. Drag an edge or corner to resize freely, or hold Shift to preserve the frame's aspect ratio. Text has a **Wrap text to frame** control.
- YouTube playback controls stay active in the editor. Hover over the video and click the **Frame** handle at the top to select it and show resize handles; drag **Frame** to move it. You can also select it in Layers and set **W/H** in its properties.
- Hold Shift or Ctrl and click layers on the canvas or in the Layers panel to add or remove them from the selection. Drag any selected layer to move the selection together, use the arrow keys on the canvas to nudge it, or press Delete to remove it.
- Drag from the workspace around the slide or from empty space on the slide to box-select text layers. Use **Box select text** in the canvas toolbar to start the drag over an image or another layer. Hold Shift to add to the current selection. Use the Slide properties to change the selected text layers' font, size, color, or alignment together.
- Edit font family, size, color, bold, italic and alignment for selected text boxes together. The selection's X and Y fields move the whole selection while preserving spacing.
- The Layers panel groups Text, Shapes and Media. Click a group heading to collapse or expand it. Use the selection button beside the heading to select the whole group and click it again to deselect the group. New layers follow that front-to-back order. Use **Bring forward** and **Send backward** to adjust the stacking of selected layers.
- Select a text box and use **Font family** in the Slide properties to override its inherited font. Choose the first option to restore inheritance.
- Resize handles stay accessible past the slide edge. Scroll the workspace to reach them, or use **Fit slide to canvas** to restore the centered 100% view.
- Double-click an image or choose **Crop image** in its properties. Drag inside the frame to reposition the image, use the zoom buttons to scale the image inside it, or drag the handles to change the crop window. **Mask shape** supports rectangle, rounded rectangle, and ellipse. Crop and mask settings are saved in the slide JSON.
- Add shapes with the square button beside **Media**. Shapes and connectors have editable positions, fill and stroke controls. Imported table text is editable as individual cell layers.
- **Present** starts from the current slide and attempts video playback with sound. If the browser requires a click, use the video's play button. YouTube's own controls include captions when the video provides them. The editor's hover controls are reserved for editing.
- Use Enter, arrow keys, Space or Page Up and Page Down to navigate a presentation. Escape returns to the editor. Chrome preloads adjacent slides, using lighter display copies for large images. The presentation controls appear when hovered or focused and omit slide numbers.

## JSON and media

Use **File → New presentation** to create a deck, or **File → Open JSON** to add a deck to the library. Click the presentation name in the top bar to switch decks. The slide rail and grid switch slides within the open deck. For new presentations, imported JSON and unpacked packages, the app saves the deck, media, versions and last slide in `presentations/<presentation-name>/`. It rebuilds the browser library from those files on startup, so clearing browser data does not remove these decks. When local presentation folders exist, Home lists those folders only. Previous browser-only records, their versions, and media are retained as a recovery backup instead of being merged into Home. Clearing the browser cache is not required.

**File → Export JSON** downloads the open deck with browser uploads embedded and bundled and remote assets linked. For deck files and media you maintain manually, use one folder per deck.

Run **npm run dev** or **npm run preview** to enable local file storage. Restart the server after updating the app. A plain static server (including the Python command above) can view older browser decks, but cannot create presentation folders, unpack packages into the repository or save edits there. Unpack reports an error when the local storage server is unavailable.

To move an edited deck between machines, use **File → Package ZIP** and transfer that file. In No PPT on the other machine, choose **File → Unpack ZIP**. Unpack ZIP extracts the archive into a new `presentations/<presentation-name>/` folder; a repeated import creates a separate folder without overwriting the first. The ZIP contains the open deck, its saved versions, and their local images, videos, and thumbnails. YouTube and other remote media stay linked. Install any fonts used by the deck on the destination machine.

~~~text
presentations/          # local presentation folders
  project-review/
    deck.json
    media/
    versions/
      v1.json
    no-ppt-package.json
    workspace.json      # saved versions and last slide
  workspace.json        # last open presentation
public/
  decks/
    project-review/
      deck.json
      media/
        cover.jpg
    design-workshop/
      deck.json
      media/
  media/              # assets you want to share across decks
~~~

Each presentation folder contains its deck JSON, package manifest, media and saved versions. To move a complete presentation to another machine, use **Package ZIP** so its media and version history travel with it.

Store the full ordered slide list in each `deck.json`. The app resolves relative media links from the app URL. For example, use `./decks/project-review/media/cover.jpg` from either deck. Unpacked decks load local media through the app server, which supports seeking in video files. You can edit their `deck.json` directly while the app is closed, then reload the app to see the changes. **New presentation** and **Open JSON** also create their own presentation folders. External and existing linked media stay linked; uploaded and embedded media are written into the deck’s `media/` folder.

**Versions → Save version** writes a numbered JSON file with the snapshot and commit message. The browser also records it in the Versions menu. Use **File → Open JSON** to reopen a version file from disk with its linked media available. Use **Package ZIP** to transfer the versions and their media to another browser.

The version 1 JSON stores slides in presentation order and each slide's layers from back to front. A slide can optionally carry a **thumbnail** link for the rail and grid. Layer **x**, **y**, **w**, and **h** are percentages of slide dimensions. Text sizes use a 1600-unit design width. Text can include styled paragraph runs and text-box insets. Media layers have a **src** link with optional poster and crop. Shape layers describe their geometry, fill, and stroke. Slides and layers support simple entrance effects.

## Import and export PowerPoint

Choose **Import PowerPoint** from Home or the **File** menu and select a `.pptx`. The local server creates a new folder in `presentations/` with editable text, images, video, and basic shapes. It keeps embedded media in the presentation folder. Install the source fonts for closer text wrapping and line spacing.

Choose **File → Export PowerPoint** to save the current slides as a `.pptx`. The export includes editable text, local images, and supported local videos. External media stays linked. Source decks can contain features such as tables, charts, custom effects, and animation timelines that the PowerPoint conversion approximates or skips. Open **conversion notes** after import or export to see reported issues by slide.

The test suite includes 16:9 and 4:3 PPTX fixtures with mixed-language text, an asymmetric image crop, rotated objects, and an embedded H.264 MP4. Run `npm test` to check import, edit, export, and reopen.

### Legacy converter

The Windows PowerShell converter can still rebuild the original bundled deck. It also converts legacy metafiles to PNG and reconstructs basic table cell text.

Regenerate the bundled deck with the command below. Stop the app server while replacing media it serves.

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/convert-pptx.ps1 -All -OutputDirectory public/full-deck -MediaUrlPrefix ./full-deck/media -ThumbnailUrlPrefix ./full-deck/thumbnails
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/prepare-screen-media.ps1
~~~

For another deck, set **-InputFile**, **-DeckName**, **-OutputDirectory**, and **-MediaUrlPrefix**. You can also run the script directly in PowerShell with a selection such as **-Slides 11,13,82** in place of **-All**. Use **-ThumbnailUrlPrefix** to link existing thumbnails under the output directory's **thumbnails/** folder. Open the generated **starter.json** from the File menu.
