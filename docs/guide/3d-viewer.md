# The 3D Viewer

The 3D Viewer shows 3D models and lets you see them move. It plays the animations in a model file, lets you blend several
of them, and can make movement of its own from formulas.

Pick the **3D** Workspace in the tabs at the top, or choose **3D Viewer** in the editor menu of any Area.

![The 3D Workspace: a creature halfway between walking and running, with the weight of each animation at the top left, the playback bar below it, and the settings of the Run clip in Properties](images/3d-viewer.png)

## Open a model

Drop a model file on the viewer. It becomes a new **3D Scene**, which is a Document like any other: it can be saved, undone and
duplicated.

If the file is in the folder of your Project, double-click it in the [Outliner](editors.md#the-outliner) while a 3D Viewer is open. That is for a
quick look: your folder stays as it was, and a second double-click shows the same scene again. If you change the scene, the next
Save writes it as a new 3D Scene with its own copy of the model. The model file itself is never changed.

| File | Notes |
|---|---|
| glTF (`.glb`, `.gltf`) | The best choice: colours, pictures, animations, bones and shape keys. Drop a `.gltf` together with the files beside it; in the Project's folder they are found. |
| FBX (`.fbx`) | Also with animations, but pictures outside the file are not read. |
| OBJ, STL, PLY (`.obj`, `.stl`, `.ply`) | The shape only. You give it a colour. |

A Blender file (`.blend`) cannot be read. In Blender, use **File › Export › glTF 2.0**.

To put more in the same scene, use **Add ▾** in the header: another model file, or a simple shape such as a box or a sphere.
To swap a model for a newer version of its file and keep its animation, select it and click **Replace…** in Properties.

## Look around

| To | Do this |
|---|---|
| Turn the view | Drag |
| Move the view | Right-drag, or Shift+drag |
| Go nearer or further | Mouse wheel |
| See everything | Home |
| See what is selected | F |
| Look from the front, the side or above | **View ▾** |

Click an object to select it. Its place, size, colour and animation are then in Properties.

**View ▾** also shows or hides the grid, the bones, the wireframe and the layer weights.

## Move, turn and resize objects

This is only needed to arrange a scene with several objects. Pick a tool at the left of the viewer, and the selected object gets
coloured **handles**. Red is X (left and right), green is Y (up and down) and blue is Z (back and forth).
The tool says what they do:

![The ball is selected, with a red, a green and a blue arrow. The Move tool is on in the toolbar at the left](images/3d-handles.png)

| Tool | Key | Drag |
|---|---|---|
| **Select** | W | Nothing: there are no handles. This is how a viewer starts |
| **Move** | G | An arrow for one direction, a square for two, or the white middle for any |
| **Rotate** | R | A ring to turn around one axis, or the outer ring to turn it as you see it |
| **Scale** | S | A box for one direction, or the white middle to keep its shape |

- The numbers in Properties change as you drag. Type there for an exact place.
- Hold **Ctrl** for even steps: a tenth of a grid square, 15 degrees, or a tenth of the size.
- Press **Esc** before you let go to put it back.
- To move several objects together, Shift+click each of them. They turn and grow around the one you clicked last.
- An animated object waits while you drag it, and its whole movement goes along.
- To move an object along its own directions after you turned it, tick **View ▾ › Follow the Object’s Rotation**.

## Play

The bar at the bottom has **Back to start**, **Play** (or **Space**), a slider to go to any moment, and the speed.

The same moment always looks the same, so you can go back and forth to study a movement. If your computer is set to reduce
motion, a scene waits for you to press Play.

A scene goes on until you stop it. To repeat it, click an empty place and set **Start again after** in Properties.

## Animate and blend

Everything that moves an object is in its **Animation** list in Properties. Each entry is a **layer**. There are two sorts:

- a **clip** is an animation from the model's file, such as Walk
- a **motion** is made here, from formulas

Add one with **+** in the list, or with **Add ▾** in the viewer.

Layers work from the top down, and each has a **Weight**, the bar beside its name. Drag it to see the blend change.

- **Over the layers above** takes their place. At a weight of 0.5 you see half of each, such as something between a walk
  and a run.
- **Added to the layers above** puts its movement on top of theirs, such as a wagging tail on a walk.

For a walk and a run, turn on **In step** for the second clip. Their feet then move together while they blend.

A clip can repeat **Again and again**, **Back and forth**, or play **Once**.

The viewer lists the layers of the selected object at the top left, with how much of each there is at that moment. Click one to
select it.

## Make your own motion

Start from one of the ready-made motions, such as **Spin**, **Sway**, **Bob** or **Wobble**, and change it. In Properties:

- **Changes** says what moves: rotation, position, scale or a shape key.
- **Part** picks one part of the model, such as the head. **Parts under it** includes all that hangs from it, such as the rest of a tail.
- **X**, **Y** and **Z** are formulas.

A formula works out a number from the time `t`, in seconds:

| Formula | What it does |
|---|---|
| `t * 90` | goes on turning, 90 degrees each second |
| `sin(t * 2) * 15` | sways 15 degrees to each side |
| `noise(t) * 10` | wanders about, up to 10 degrees |
| `sin(t * 7 - i * 0.7) * 8` | runs a wave down a tail: `i` is 0 for the first part, 1 for the next, and so on |

Rest the pointer on the name of a formula field to see all the functions. If something in it is not understood, Properties says what.

### Control it with your own sliders

A formula can use your own [custom properties](editors.md#add-your-own-properties) by name. One slider can then drive several things:

1. Select the object. Under **Custom Properties**, click **+**, choose **Factor**, and call it `Speed`.
2. Select the Run layer and type `Speed` in **Weight formula**.
3. Select the object again and drag **Speed** from 0 to 1. The walk turns into a run.

In a name with spaces, type `_` for each: *Walk speed* is `Walk_speed`.

## Not yet

- Exporting a scene, a picture or a video
- glTF files compressed with Draco or Meshopt. Export the file again without compression.
