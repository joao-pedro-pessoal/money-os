"""The scripts of the videos compose.py can make: VIDEO=<name> picks one.

A feature is one screen and one sentence of at most six words, for `d` seconds.
`cards` are (box, height of its middle on the frame, width on the frame). A
feature with `steps` changes screen while it lasts: (second, screen), with `taps`
(second, screen, box) where a finger touches. Boxes are the ones capture.cjs
measured, in ecras.json. `sign` is the colour of the key words in black and white:
red (`minus`) for money that leaves, green for the rest.

`say` is what Penny says out loud: for each part, (second it starts, text, and how fast if not as usual). voz.py makes the voice.
"""

VIDEOS = {
    # The first one, 28 s: everything the app does.
    'cartoes': dict(
        name='2026-12-21-cartoes-telemovel', screens='ecras',
        hook=dict(text='Where did your money go?', key={'money'}, sign='minus'),
        features=[
            dict(screen='home', scroll=0, label='Net worth', text='All your money. One number.', key={'One', 'number.'},
                 cards=[('networth', 1040, 960)]),
            dict(screen='home', scroll=505, label='This month', text='Know what you can still spend.', key={'still', 'spend.'},
                 cards=[('month', 1040, 960)]),
            dict(screen='goals', scroll=90, label='Goals', text='Watch your goals fill up.', key={'goals'},
                 cards=[('goal1', 760, 880), ('goal2', 1085, 880), ('goal3', 1410, 880)]),
            dict(screen='subs', scroll=330, label='Subscriptions', text='See what every subscription costs.', key={'subscription'}, sign='minus',
                 cards=[('committed', 800, 940), ('split', 1190, 980)]),
            dict(screen='report', scroll=330, label='Reports', text='Your whole month. One report.', key={'One', 'report.'},
                 cards=[('totals', 1050, 960)]),
        ]),
    # Writing down a coffee, with the taps on screen.
    'cafe': dict(
        name='2026-12-22-registo-rapido', screens='ecras-anuncios', pose=(40, 12, 12, 1.2, 195, 422, 470, 1330),
        hook=dict(text='Tracking money takes forever?', key={'forever'}, sign='minus'),
        features=[
            dict(screen='home', scroll=0, d=6.0, label='Quick entry', text='Type it. Tap it. Done.', key={'Done.'}, cards=[],
                 steps=[(0.55, 'entry-0'), (1.45, 'entry-1'), (1.65, 'entry-2'), (1.85, 'entry-3'), (2.75, 'entry-4'), (3.75, 'entry-5'), (4.75, 'entry-6')],
                 taps=[(0.28, 'home', 'plus'), (2.65, 'entry-0', 'dining'), (3.45, 'entry-0', 'note'), (4.6, 'entry-0', 'save')]),
            dict(screen='home-after', scroll=150, d=3.7, label='Latest entries', text='Every coffee, accounted for.', key={'accounted', 'for.'},
                 cards=[('latest', 1020, 980)]),
            dict(screen='home-after', scroll=800, d=4.0, label='Budgets', text='Your budget updates itself.', key={'updates', 'itself.'},
                 cards=[('budgets', 1130, 920)]),
        ]),
    # Subscriptions nobody remembers.
    'subscricoes': dict(
        name='2026-12-22-subscricoes', screens='ecras-anuncios', pose=(-14, 30, -13, 1.25, 195, 422, 600, 1350), settle=1330,
        hook=dict(text='Still paying for that gym?', key={'gym'}, sign='minus'),
        features=[
            dict(screen='subs', scroll=330, d=3.9, label='Subscriptions', text='Small charges. Real money.', key={'Real', 'money.'}, sign='minus',
                 cards=[('committed', 1040, 960)]),
            dict(screen='subs', scroll=400, d=3.9, label='Over a year', text='Now look at the year.', key={'year.'}, sign='minus',
                 cards=[('year', 830, 700), ('top', 1260, 700)]),
            dict(screen='subs', scroll=830, d=3.9, label='Every charge', text='Find the one you forgot.', key={'forgot.'},
                 cards=[('gym', 1040, 960)]),
        ]),
    # The month that ends before the money does.
    'fim-do-mes': dict(
        name='2026-12-22-fim-do-mes', screens='ecras-anuncios', pose=(46, 20, 16, 1.18, 195, 422, 460, 1340),
        hook=dict(text='Broke before payday? Again?', key={'Broke', 'Again'}, sign='minus'),
        features=[
            dict(screen='spending', scroll=230, d=3.9, label='Where it goes', text='See where payday really went.', key={'really', 'went.'}, sign='minus',
                 cards=[('rent', 800, 920), ('groceries', 1060, 920), ('dining', 1320, 920)]),
            dict(screen='home', scroll=800, d=3.7, label='Budgets', text='Give every category a limit.', key={'limit.'},
                 cards=[('budgets', 1130, 920)]),
            dict(screen='home', scroll=505, d=3.7, label='This month', text="Know what's left to spend.", key={'left'},
                 cards=[('month', 1040, 960)]),
            dict(screen='goals', scroll=90, d=3.7, label='Goals', text='And still save for Japan.', key={'Japan.'},
                 cards=[('goal', 1040, 960)]),
        ]),
    # Fast ones: a cut every beat or two, for people about to scroll past. `first` is when the hook ends.
    'dez-coisas': dict(
        name='2026-12-23-dez-coisas', screens='ecras-anuncios-rapidos', fast=True, first=1.8, pose=(38, 14, 10, 1.25, 195, 422, 500, 1330),
        hook=dict(text='10 things. One money app.', key={'10', 'things.'}, sign='plus'),
        features=[
            dict(screen='home', scroll=0, d=1.2, label='1 of 10', text='Your net worth.', key={'worth.'}, cards=[('networth', 1090, 980)]),
            dict(screen='accounts', scroll=0, d=1.2, label='2 of 10', text='Every account.', key={'Every'}, cards=[('total', 830, 940), ('list', 1315, 940)]),
            dict(screen='home-after', scroll=150, d=1.2, label='3 of 10', text='Every coffee.', key={'coffee.'}, sign='minus', cards=[('latest', 1060, 1000)]),
            dict(screen='spending', scroll=230, d=1.2, label='4 of 10', text='Where it all goes.', key={'goes.'}, sign='minus',
                 cards=[('rent', 820, 960), ('groceries', 1080, 960), ('dining', 1340, 960)]),
            dict(screen='home', scroll=800, d=1.2, label='5 of 10', text='A limit for everything.', key={'limit'}, cards=[('budgets', 1130, 940)]),
            dict(screen='home', scroll=505, d=1.2, label='6 of 10', text="What's left to spend.", key={'left'}, cards=[('month', 1090, 980)]),
            dict(screen='subs', scroll=400, d=1.2, label='7 of 10', text='Subscriptions, per year.', key={'year.'}, sign='minus',
                 cards=[('year', 830, 700), ('top', 1260, 700)]),
            dict(screen='goals', scroll=90, d=1.2, label='8 of 10', text='Goals filling up.', key={'Goals'},
                 cards=[('goal1', 780, 900), ('goal', 1110, 900), ('goal3', 1440, 900)]),
            dict(screen='debts', scroll=60, d=1.2, label='9 of 10', text='What you owe.', key={'owe.'}, sign='minus', cards=[('owed', 860, 940), ('worth', 1230, 960)]),
            dict(screen='home-private', scroll=0, d=1.8, out=0.62, label='10 of 10', text='Hidden in one tap.', key={'Hidden'}, cards=[('networth', 1090, 980)],
                 steps=[(-1.0, 'home'), (0.42, 'home-private')], taps=[(0.36, 'home-private', 'eye')]),
        ]),
    'seis-perguntas': dict(
        name='2026-12-23-seis-perguntas', screens='ecras-anuncios-rapidos', fast=True, first=2.0, pose=(-40, 16, -12, 1.25, 195, 422, 590, 1330),
        hook=dict(text='Can you answer these 6?', key={'6'}, sign='minus'),
        features=[
            dict(screen='home', scroll=0, d=1.5, label='Question 1', text='How much do you have?', key={'have'}, cards=[('networth', 1090, 980)]),
            dict(screen='spending', scroll=230, d=1.5, label='Question 2', text='Where did it go?', key={'go'}, sign='minus',
                 cards=[('rent', 820, 960), ('groceries', 1080, 960), ('dining', 1340, 960)]),
            dict(screen='home', scroll=505, d=1.5, label='Question 3', text='What can you still spend?', key={'still', 'spend'}, cards=[('month', 1090, 980)]),
            dict(screen='subs', scroll=330, d=1.5, label='Question 4', text='And your subscriptions?', key={'subscriptions'}, sign='minus',
                 cards=[('committed', 850, 960), ('year', 1240, 720)]),
            dict(screen='debts', scroll=60, d=1.5, label='Question 5', text='How much do you owe?', key={'owe'}, sign='minus', cards=[('owed', 1060, 980)]),
            dict(screen='goals', scroll=90, d=1.5, label='Question 6', text='How close is Japan?', key={'Japan'}, cards=[('goal', 1080, 980)]),
        ]),
    'folha-de-calculo': dict(
        name='2026-12-23-folha-de-calculo', screens='ecras-anuncios-rapidos', fast=True, first=1.8, pose=(42, -10, 14, 1.25, 195, 422, 480, 1330),
        hook=dict(text='Still using a spreadsheet?', key={'spreadsheet'}, sign='minus'),
        features=[
            dict(screen='home', scroll=0, d=2.4, label='Quick entry', text='Add it in seconds.', key={'seconds.'}, cards=[],
                 steps=[(0.3, 'entry-0'), (0.62, 'entry-1'), (0.72, 'entry-2'), (0.82, 'entry-3'), (1.12, 'entry-4'), (1.4, 'entry-5'), (1.82, 'entry-6')],
                 taps=[(0.22, 'home', 'plus'), (1.08, 'entry-0', 'dining'), (1.74, 'entry-0', 'save')]),
            dict(screen='home-after', scroll=800, d=1.2, label='Budgets', text='Budgets update themselves.', key={'themselves.'}, cards=[('budgets', 1130, 940)]),
            dict(screen='subs', scroll=330, d=1.2, label='Subscriptions', text='Subscriptions add up.', key={'add', 'up.'}, sign='minus', cards=[('committed', 1060, 980)]),
            dict(screen='goals', scroll=90, d=1.2, label='Goals', text='Goals show progress.', key={'progress.'},
                 cards=[('goal1', 780, 900), ('goal', 1110, 900), ('goal3', 1440, 900)]),
            dict(screen='report', scroll=330, d=1.2, label='Reports', text='Reports write themselves.', key={'Reports'}, cards=[('totals', 1090, 980)]),
            dict(screen='home', scroll=0, d=1.8, label='Themes', text='Pick your colour.', key={'colour.'}, cards=[],
                 steps=[(0.3, 'home-gold'), (0.7, 'home-emerald'), (1.1, 'home-indigo'), (1.5, 'home')]),
        ]),
    # With Penny, the mascot (see penny.py for what a take is). In the first one it shows the app around.
    'penny-apresenta': dict(
        name='2026-12-27-penny-apresenta', screens='ecras-anuncios-rapidos', fast=True, first=2.0, pose=(-34, 12, -9, 1.2, 195, 422, 560, 1200),
        hook=dict(text="Hi, I'm Penny. I track money.", key={'Penny.'}),
        features=[
            dict(screen='home', scroll=0, d=1.6, label='Net worth', text='This is all your money.', key={'all'}, cards=[('networth', 1190, 980)]),
            dict(screen='accounts', scroll=0, d=1.5, label='Accounts', text='Every account, in one place.', key={'one', 'place.'},
                 cards=[('total', 1050, 860), ('list', 1490, 860)]),
            dict(screen='spending', scroll=230, d=1.5, label='Spending', text='I see where it goes.', key={'goes.'}, sign='minus',
                 cards=[('rent', 1010, 960), ('groceries', 1262, 960), ('dining', 1514, 960)]),
            dict(screen='home', scroll=800, d=1.5, label='Budgets', text='I keep an eye on limits.', key={'limits.'}, cards=[('budgets', 1310, 820)]),
            dict(screen='home', scroll=505, d=1.5, label='This month', text="And on what's left to spend.", key={'left'}, cards=[('month', 1190, 980)]),
            dict(screen='goals', scroll=150, d=1.7, label='Goals', text="Japan? You're 72% there.", key={'72%'}, cards=[('goal', 1070, 900), ('goal3', 1410, 900)]),
            dict(screen='home-private', scroll=0, d=2.4, out=0.62, label='Private', text='And I can keep secrets.', key={'secrets.'}, cards=[('networth', 1190, 980)],
                 steps=[(-1.0, 'home'), (0.42, 'home-private')], taps=[(0.36, 'home-private', 'eye')]),
        ],
        penny=[
            dict(part='hook', at=(540, 1690), size=236, drop=(-0.3, 0.56, 640), keys=[(0, 'tuck', 'smile'), (0.3, 'stand', 'smile'), (0.55, 'wave', 'happy')]),
            dict(part=0, on=(0, 0.77), size=128, keys=[(0, 'sitCheer', 'happy'), (0.62, 'sitPoint', 'smile')]),
            dict(part=1, on=(0, 0.5), size=140, sink=1.35, behind=True, rise=(0.38, 0.3, 2.4), keys=[(0, 'stand', 'smile'), (0.95, 'stand', 'wink')]),
            dict(part=2, on=(0, 0.3), size=108, keys=[(0, 'search', 'smile'), (0.7, 'search', 'wow')]),
            dict(part=3, on=(0, 0.5), size=120, drop=(0.32, 0.3, 700), keys=[(0, 'tuck', 'smile'), (0.6, 'sit', 'smile'), (0.95, 'sitPoint', 'calm')]),
            dict(part=4, on=(0, 0.25), size=128, keys=[(0, 'sit', 'smile'), (0.6, 'sitCheer', 'happy')]),
            dict(part=5, on=(0, 0.62), size=108, jumps=[(0.62, 0.5, 130, 1)], keys=[(0, 'stand', 'smile'), (0.6, 'tuck', 'happy'), (1.05, 'cheer', 'happy')]),
            dict(part=6, on=(0, 0.5), size=132, keys=[(0, 'sit', 'smile'), (0.85, 'hide', 'shy'), (1.5, 'peek', 'wink')]),
            dict(part='end', at=(540, 694), size=118, drop=(0.5, 0.34, 900), keys=[(0, 'tuck', 'smile'), (0.82, 'sit', 'smile'), (1.15, 'sitWave', 'happy')]),
        ]),
    # And a story: a coin whose friends keep vanishing finds out where they go.
    'penny-amigos': dict(
        name='2026-12-27-penny-amigos', screens='ecras', fast=True, first=2.5, pose=(34, 12, 9, 1.2, 195, 422, 520, 1200),
        hook=dict(text='My friends keep disappearing.', key={'disappearing.'}, sign='minus'),
        features=[
            dict(screen='subs', scroll=330, d=1.8, label='Subscriptions', text='Subscriptions took some of them.', key={'took'}, sign='minus',
                 cards=[('committed', 1040, 940), ('split', 1410, 940)]),
            dict(screen='report', scroll=330, d=1.7, label='Reports', text='So I went looking.', key={'looking.'}, cards=[('totals', 1230, 940)]),
            dict(screen='home', scroll=505, d=1.7, label='This month', text='I know how many are left.', key={'left.'}, cards=[('month', 1190, 980)]),
            dict(screen='goals', scroll=150, d=1.8, label='Goals', text='Some are going to Japan.', key={'Japan.'}, cards=[('goal2', 1070, 900), ('goal3', 1410, 900)]),
            dict(screen='home', scroll=0, d=1.8, label='Net worth', text='Every one of us, counted.', key={'counted.'}, cards=[('networth', 1190, 980)]),
        ],
        penny=[
            dict(part='hook', friend=True, at=(150, 1560), size=92, leave=(0.45, 0.4, -300, -1500)),
            dict(part='hook', friend=True, at=(930, 1560), size=92, leave=(0.85, 0.4, 300, -1500)),
            dict(part='hook', friend=True, at=(210, 1700), size=112, leave=(1.25, 0.4, -200, -1700)),
            dict(part='hook', at=(540, 1690), size=212, keys=[(0, 'stand', 'smile'), (0.5, 'gasp', 'wow'), (1.55, 'worry', 'worried')]),
            dict(part='hook', friend=True, at=(870, 1700), size=112, leave=(1.65, 0.4, 200, -1700)),
            dict(part=0, friend=True, on=(0, 0.14), size=56, leave=(0.6, 0.35, -200, -1100)),
            dict(part=0, friend=True, on=(0, 0.3), size=56, leave=(0.85, 0.35, 0, -1100)),
            dict(part=0, on=(0, 0.72), size=106, keys=[(0, 'stand', 'smile'), (0.62, 'gasp', 'wow'), (1.25, 'worry', 'worried')]),
            dict(part=1, on=(0, 0.35), size=116, keys=[(0, 'search', 'smile'), (0.85, 'search', 'wow')]),
            dict(part=2, on=(0, 0.77), size=128, drop=(0.32, 0.3, 700), keys=[(0, 'tuck', 'smile'), (0.6, 'sit', 'smile'), (0.9, 'sitPoint', 'smile')]),
            dict(part=3, friend=True, on=(0, 0.16), size=54, face='calm', jumps=[(0.55, 0.3, 60, 0), (0.9, 0.3, 60, 0), (1.25, 0.3, 60, 0)]),
            dict(part=3, friend=True, on=(0, 0.33), size=54, face='calm', jumps=[(0.7, 0.3, 60, 0), (1.05, 0.3, 60, 0), (1.4, 0.3, 60, 0)]),
            dict(part=3, on=(0, 0.66), size=106, keys=[(0, 'travel', 'happy')]),
            dict(part=4, friend=True, on=(0, 0.1), size=56, face='calm', drop=(0.4, 0.28, 800)),
            dict(part=4, friend=True, on=(0, 0.24), size=56, face='calm', drop=(0.55, 0.28, 800)),
            dict(part=4, friend=True, on=(0, 0.9), size=56, face='calm', drop=(0.7, 0.28, 800)),
            dict(part=4, on=(0, 0.57), size=128, keys=[(0, 'sit', 'smile'), (0.8, 'sitCheer', 'happy')]),
            dict(part='end', friend=True, at=(190, 992), size=52, face='calm', drop=(0.85, 0.34, 1100)),
            dict(part='end', friend=True, at=(316, 992), size=52, face='calm', drop=(1.0, 0.34, 1100)),
            dict(part='end', friend=True, at=(764, 992), size=52, face='calm', drop=(1.1, 0.34, 1100)),
            dict(part='end', friend=True, at=(890, 992), size=52, face='calm', drop=(0.92, 0.34, 1100)),
            dict(part='end', at=(540, 694), size=118, drop=(0.5, 0.34, 900), keys=[(0, 'tuck', 'smile'), (0.82, 'sit', 'smile'), (1.35, 'sitCheer', 'happy')]),
        ]),
}


def talking(base, first, lengths, say):
    """The same video with Penny's voice: each part lasts as long as its line needs."""
    v = VIDEOS[base]
    return dict(v, name=v['name'] + '-voz', first=first, tail=3.3, say=say, features=[dict(f, d=d) for f, d in zip(v['features'], lengths, strict=True)])


VIDEOS['penny-apresenta-voz'] = talking('penny-apresenta', 2.0, [1.6, 2.1, 1.6, 2.0, 1.8, 2.6, 2.6], {
    'hook': (0.2, "Hi! I'm Penny. I track money."), 0: (0.2, 'This is all your money.'), 1: (0.3, 'Every account, in one place.'), 2: (0.2, 'I see where it goes.'),
    3: (0.4, 'I keep an eye on limits.'), 4: (0.2, "And on what's left to spend."), 5: (0.2, "Japan? You're seventy-two percent there!"),
    6: (0.9, 'And, I can keep secrets.'), 'end': (0.8, 'Money O.S. Your money. One place.')})
VIDEOS['penny-amigos-voz'] = talking('penny-amigos', 2.5, [2.1, 1.7, 2.0, 1.8, 1.9], {
    'hook': (0.5, 'My friends keep disappearing!'), 0: (0.2, 'Subscriptions took some of them.'), 1: (0.2, 'So, I went looking.'), 2: (0.4, 'I know how many are left.'),
    3: (0.2, 'Some are going to Japan!'), 4: (0.2, 'Every one of us, counted.'), 'end': (0.8, 'Money O.S. Your money. One place.')})
# Penny alone, so eager that it forgot the app: it runs off and pushes the phone in. Then the usual tour.
VIDEOS['penny-espera-voz'] = dict(
    VIDEOS['penny-apresenta-voz'], name='2026-12-27-penny-espera-voz', first=7.9, pose=(-30, 10, -6, 1.42, 195, 422, 390, 1260), beside=390, arrive=(5.5, 0.95, 1300), hook=None,
    intro=[(-0.4, 1.35, "Hi, I'm Penny.", {'Penny.'}), (1.35, 3.05, 'And this is Money OS!', {'Money', 'OS!'}), (3.6, 5.3, 'Wait a second...', {'second...'}), (6.6, 7.75, 'Here it is!', {'Here'})],
    penny=[
        dict(part='hook', at=(420, 1610), size=226, moves=[(4.7, 0.6, 1100)],
             keys=[(0, 'wave', 'happy'), (1.4, 'present', 'happy'), (2.95, 'lost', 'wow'), (3.4, 'gasp', 'worried'), (4.6, 'run', 'worried')], until=5.35),
        dict(part='hook', at=(2146, 1690), size=170, since=5.5, moves=[(5.5, 0.95, -1300)], jumps=[(6.6, 0.42, 150, 1)],
             keys=[(0, 'push', 'smile'), (6.55, 'tuck', 'happy'), (6.95, 'cheer', 'happy')]),
    ] + [p for p in VIDEOS['penny-apresenta']['penny'] if p['part'] != 'hook'],
    say=dict(VIDEOS['penny-apresenta-voz']['say'], hook=(0.15, "Hi! I'm Penny."), hook2=(1.35, 'And this is Money O.S!'), hook3=(3.35, 'Oh no. Wait a second!'), hook4=(6.7, 'Here it is!', 0.8)))
