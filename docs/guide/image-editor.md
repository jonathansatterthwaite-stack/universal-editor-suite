# The Image Editor

The Image Editor paints pictures dot by dot: icons, textures and pixel art. It also paints what a Plugin keeps as squares, such as the
ground of a game's map.

It is in the editor menu of any Area. Double-click a `.png` file in the [Outliner](editors.md#the-outliner) to open it.

![An icon of a mushroom, painted with Mirror on. The tools are at the left, and the colours below](images/image.png)

## Start a picture

**+ New Image** makes one of 64 × 64 dots. An empty Image Editor also offers an icon of 32 × 32 and textures of 256 × 256 and 1024 × 1024.

A picture is a PNG file in your folder. Saving writes back exactly the colours you see. JPEG, WebP, GIF and BMP files open too, but only
to look at: change one, and Save makes a PNG beside it.

Set the size with **Width** and **Height** in Properties. That cuts or adds at the right and the bottom, and doesn't stretch the
picture. The most is as many dots as 1024 × 1024. A larger picture isn't opened, but one you import is made smaller.

## Paint

| Tool | Key | What it does |
|---|---|---|
| **Brush** | B | Drag to paint. Shift+click goes on in a straight line from where you stopped |
| **Eraser** | E | Makes it see-through |
| **Line** | L | Drag from end to end. Hold Shift for straight or diagonal |
| **Rectangle** | R | Drag from corner to corner. Hold Shift for a square |
| **Fill** | F | Fills everything of one colour that hangs together. Hold Shift to fill it wherever it is |
| **Pick** | I | Paints with the colour you click. **Alt+click** does this with any tool |
| **Select** | S | Drag around a part, then move or copy it |

The bar below has the options of the tool, such as its size, and the colours to choose from. After the usual ones come those in your picture.
Click the box at the left for any other colour. **Opacity** makes it see-through: it takes the place of what is there and isn't mixed with it.

**Mirror ▾** paints the other side as well: left and right, top and bottom, all four corners, or turned half round. It works for what
you paste, move and delete too.

## Move, copy and crop

Drag a rectangle with **Select**. Then:

- Drag what is in it to move it, or use the arrow keys. Shift+arrow moves it by 8.
- Copy, cut, paste, duplicate and delete it with the [usual keys](documents.md#copy-and-paste).
- Right-click to flip it, turn it, or **Crop to Selection**.

What you paste or move floats until you press **Enter**, click elsewhere or pick another tool. **Esc** puts it back.

You can also paste a picture you copied in another app.

While something is selected, the other tools paint only there.

## Look closer

The wheel zooms. Drag with the middle button, or hold Space and drag, to move the picture. **Home** shows all of it. The button with the
percentage has fixed sizes, and turns the **Grid** on and off.

## Paint what isn't a picture

Some Plugins have Documents with pictures in them. The Image Editor shows those too, and saves into the same file. For example, a
strategy game's map has the ground, how high it is, and how deep the water is.

- The colours have **names** then, and you choose from those. Point at one to read its name.
- If there are several **layers**, choose which to paint in the header. **Show Only This Layer** hides the rest.
- If the file has several pictures, a button in the header chooses one.
- The Plugin decides what is allowed. If something isn't, a message says why and nothing changes.

Paste a picture, and each dot becomes the nearest colour there is. That turns a grey picture into hills.

## Not there yet

Layers in your own pictures, soft brushes, filters, and copying a picture out to another app.
