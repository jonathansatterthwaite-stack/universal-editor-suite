from types import SimpleNamespace


class Creature(SimpleNamespace):
    pass


party = [
    Creature(
        name='Sprig',
        level=12,
        moves=['Tackle', 'Leafage'],
        stats={'hp': 45, 'atk': 49},
    ),
    Creature(
        name='Emberkit',
        level=9,
        moves=['Scratch', 'Ember', 'Growl'],
        stats={'hp': 39, 'atk': 52},
    ),
]

bag = {'potion': 3, 'moon-dew': 1, 'badges': {'leaf', 'stone'}}
grid = [[1, 0, 1], [0, 1, 0], [1, 1, 0]]
spawn = ('meadow', (12, 40))
