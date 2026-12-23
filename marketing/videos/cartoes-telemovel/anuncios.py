"""The scripts of the videos compose.py can make: VIDEO=<name> picks one.

A feature is one screen and one sentence of at most six words, for `d` seconds.
`cards` are (box, height of its middle on the frame, width on the frame). A
feature with `steps` changes screen while it lasts: (second, screen), with `taps`
(second, screen, box) where a finger touches. Boxes are the ones capture.cjs
measured, in ecras.json. `sign` is the colour of the key words in black and white:
red (`minus`) for money that leaves, green for the rest.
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
}
