export const decorativeItemKeys = new Set([
  'Aluminium laptop stand · left',
  'Aluminium laptop stand · right',
  'Apple EarPods · 3.5 mm',
  'Light grey hard carrying case',
  'Graphite workstation desk',
  'Rolling drawer pedestal',
  'Watch charging stand',

  'ALEX black-brown desk',
  'Display desk',
  'ELLOVEN anthracite bamboo riser',

  'Castle display shelf',
  'FJÄLLBO 100 × 136 cm',
  'bin-hardware',
  'bin-tools',

  'Black matted picture frame',
  'FJÄLLBO 100 × 136 cm@FJÄLLBO_100_×_136_cm001',
  'funko-burnout',
  'funko-cuddle',
  'funko-drift',
  'funko-elsa',
  'funko-erza',
  'funko-genie',
  'funko-geralt',
  'funko-goose',
  'funko-half-kakuja',
  'funko-kaneki',
  'funko-kratos',
  'funko-naruto',
  'funko-natsu',
  'funko-omega',
  'funko-porg',
  'funko-sakura',
  'funko-sasuke',
  'funko-skull-trooper',
  'funko-sulley',
  'funko-toothless',
  'funko-touka',
  'funko-yennefer',
  'bin-gardening',
  'HP DeskJet 2810e',
  'bin-miscellaneous',
  'Printer display shelf',

  'Corength adjustable dumbbells and case',
  'Corength TS 900',
  'Interlocking exercise mats',
  'Rolled violet exercise mat',

  'poster-titan',
  'poster-chainsaw',
  'Disney panorama',
  'poster-dandadan',
  'poster-rune',
  'poster-miku',
  'poster-purple-poster',
  'poster-sorcerer',
  'poster-tour-poster',

  'ÄPPLARYD sofa',
  'Clipped photo frames',
  'Wall air conditioner',

  'Ceiling',
  'Door',
  'Power outlets',
  'South window',
  'Wood floor',
]);

// One destination per object. For older hardware, prefer the manufacturer's
// specification sheet or product archive over a current replacement model.
const apple = 'https://www.apple.com/';
const specs = 'https://support.apple.com/en-us/';
const museum = 'https://www.mobilephonemuseum.com/phone-detail/';
const productLinks = new Map([
  ['14-inch MacBook Pro · M2 Pro', ['Apple', specs + '111340']],
  ['16-inch MacBook Pro · M1 Max', ['Apple', specs + '111901']],
  ['AirPods Pro 3', ['Apple', apple + 'airpods-pro/']],
  ['Apple Magic Keyboard', ['Apple', apple + 'shop/product/mjlx4ll/a/magic-keyboard-usb-c-us-english']],
  ['Apple Magic Trackpad', ['Apple', apple + 'shop/product/mxk93am/a/magic-trackpad-usb%E2%80%91c-white-multi-touch-surface']],
  ['Apple Vision Pro Travel Case', ['Apple', apple + 'apple-vision-pro/']],
  ['Apple Watch Ultra · first generation', ['Apple', specs + '111852']],
  ['Apple Watch Series 3 Nike+', ['Apple', specs + '111891']],
  ['HomePod mini · Space Grey', ['Apple', specs + '111914']],
  ['iPhone Air · 256 GB Space Black', ['Apple', apple + 'iphone-air/']],
  ['iPhone Duo · Star White', ['Apple', apple + 'iphone-duo/']],
  ['iPhone 4s, Black', ['Apple', specs + '112004']],
  ['iPhone 4s, White', ['Apple', specs + '112004']],
  ['iPhone 6, Gold', ['Apple', specs + '111954']],
  ['iPhone 7, Silver', ['Apple', specs + '111943']],
  ['iPhone X, Space Gray', ['Apple', specs + '111864']],
  ['iPhone XR, White', ['Apple', specs + '111868']],
  ['iPod classic', ['Apple', specs + '112601']],
  ['iPod touch', ['Apple', specs + '103823']],

  ['LG KG275', ['LG', 'https://www.lg.com/my/support/product-support/cs-KG275/']],
  ['Motorola d520', ['Phone Museum', museum + 'd520']],
  ['Nokia 1600', ['Phone Museum', museum + 'nokia-1600']],
  ['Nokia 3310', ['Phone Museum', museum + 'nokia-3310']],
  ['Nokia 3410', ['Phone Museum', museum + 'nokia-3410']],
  ['Nokia 5230', ['Phone Museum', museum + '5230']],
  ['Samsung GT-E1170', ['Samsung', 'https://www.samsung.com/africa_en/support/model/GT-E1170ZKAXFC/']],
  ['Samsung Wave 575 GT-S5753E', ['Samsung', 'https://www.samsung.com/in/support/model/GT-S5753PWEINU/']],
  ['Siemens C25', ['Phone Museum', museum + 'siemens-c25']],
  ['Siemens S35', ['Phone Museum', museum + 'siemens-s35']],
  ['Sony Cyber-shot DSC-W730', ['Sony', 'https://www.sony.com/electronics/support/product/dsc-w730']],
  ['Sony PSP-2000', ['PlayStation', 'https://sonyinteractive.com/en/press-releases/pspplaystationportable-becomes-slimmer-and-lighter/']],

  ['All Might · ABYstyle SFC #003', ['BigBadToyStore', 'https://www.bigbadtoystore.com/product/my-hero-academia-super-figure-collection-all-might-45389?variation=93831']],
  ['Daffy Duck plush', ['Play by Play', 'https://playbyplaytoys.es/en/collection/looney-tunes-en/#:~:text=Looney%20Tunes%20Baby%20plushtoys']],
  ['Polar bear plush', ['MINISO', 'https://minisoshop.co.uk/we-bare-bears-sitting-ice-bear-plush-toy']],
  ['BenQ ScreenBar Halo', ['BenQ', 'https://www.benq.com/en-us/lighting/monitor-light/screenbar-halo.html']],
  ['Dyson Humidify+Cool', ['Dyson', 'https://www.dyson.com/air-treatment/air-purifier-humidifiers/purifier-humidify-cool-formaldehyde-ph04']],
  ['funko-custom-pair', ['Funko', 'https://funko.com/pop-yourself.html']],
  ['Mai Sakurajima · Taito Coreful', ['Taito', 'https://www.taito.co.jp/en/taito-prize/0452106100']],
  ['Nintendo Switch 2 and dock', ['Nintendo', 'https://www.nintendo.com/us/gaming-systems/switch-2/']],
  ['PlayStation 4 Pro', ['PlayStation', 'https://blog.playstation.com/2018/08/09/introducing-the-500-million-limited-edition-ps4-pro-commemorating-500-million-systems-sold/']],
  ['PlayStation 5 Slim Digital Edition · 1 TB', ['PlayStation', 'https://www.playstation.com/en-us/ps5/']],
  ['Secretlab XL gaming chair', ['Secretlab', 'https://secretlab.eu/products/titan-evo-2022-series?sku=M08-E24SW-BLCK31X']],
  ['Xbox Series S', ['Xbox', 'https://www.xbox.com/en-US/consoles/xbox-series-s']],
  ['XD Design Bizz 16', ['XD Design', 'https://xd-design.com/products/bizz-backpack-black']],
  ['Akko MU02 Mountain Seclusion keyboard', ['Akko', 'https://en.akkogear.com/product/mu01-mountain-seclusion-mechanical-keyboard/']],
  ['1562 Prague panorama', ['Wrocław Library', 'https://bibliotekacyfrowa.pl/publication/31673']],
  ['ASUS ROG Swift PG32UCDM · 32-inch OLED', ['ASUS', 'https://rog.asus.com/us/monitors/27-to-31-5-inches/rog-swift-oled-pg32ucdm/']],
  ['Cyberpunk 2020 · The Second Edition', ['R. Talsorian', 'https://talsorianstore.com/products/cyberpunk-2020']],
  ['Deadnauts', ['itch.io', 'https://strangerspublishing.itch.io/deadnauts']],
  ['Domyos Initial Run', ['Decathlon', 'https://support.decathlon.co.uk/initial-run']],
  ['Elden Ring · Shadow of the Erdtree', ['Future Press', 'https://www.future-press.com/books/elden-ring-books-of-knowledge-volume-iii/']],
  ['Elden Ring · Shards of the Shattering', ['Future Press', 'https://www.future-press.com/books/elden-ring-vol2/']],
  ['Elden Ring · The Lands Between', ['Future Press', 'https://www.future-press.com/books/elden-ring-vol1/']],
  ['JBL Charge 6', ['JBL', 'https://www.jbl.com/JBLCHARGE6BLKAM.html']],
  ['Johnny Silverhand · Dark Horse Deluxe', ['Dark Horse', 'https://www.darkhorsedirect.com/products/cyberpunk-2077-johnny-silverhand-figure']],
  ['Maomao · Vivit Hunting', ['System Service', 'https://fans.co.jp/event/2603_kh_SS16694']],
  ['Miana · Black Cat Witch', ['JOTOYS', 'https://jotoys.store/products/miana-the-sleeping-castle-series-blind-box']],
  ['Nintendo Switch 2 Pro Controller', ['Nintendo', 'https://www.nintendo.com/us/store/products/nintendo-switch-2-pro-controller-123674/']],
  ['Nintendo Switch Lite box', ['Nintendo', 'https://www.nintendo.com/us/store/products/nintendo-switch-lite-blue/']],
  ['Pikachu Knitting Kit', ['David & Charles', 'https://www.davidandcharles.com/books/knitting-crochet/pokemon-knitting-pikachu-kit-9781446314579/']],
  ['PlayStation 5 DualSense Edge', ['PlayStation', 'https://direct.playstation.com/en-us/buy-accessories/dualsense-edge-wireless-controller']],
  ['Switch 2 Zelda case', ['Nintendo', 'https://www.nintendo.com/en-gb/Games/Nintendo-Switch-2-games/The-Legend-of-Zelda-Ocarina-of-Time-3115664.html']],
  ['The Art of Junji Ito · Twisted Visions', ['VIZ', 'https://www.viz.com/manga-books/art-book/art-of-junji-ito-twisted-visions/product/6241/hardcover']],
]);

const legoProducts = {
  10281: 'bonsai-tree',
  10369: 'plum-blossom',
  10374: 'bouquet-of-pink-roses',
  21060: 'himeji-castle',
  21265: 'the-crafting-table',
  21365: 'love-birds',
  31213: 'mona-lisa',
  40522: 'valentine-lovebirds',
  40697: 'halloween-pumpkin',
  76209: 'thors-hammer',
  76419: 'hogwarts-castle-and-grounds',
  76989: 'horizon-forbidden-west-tallneck',
  77071: 'supply-llama',
  77072: 'peely-bone',
  77073: 'battle-bus',
};

export function linkForItem(id) {
  const number = /^LEGO\b.*?\b(\d{5})\b/.exec(id)?.[1];
  if (!number) return productLinks.get(id);
  const slug = legoProducts[number];
  if (slug) return ['LEGO', 'https://www.lego.com/en-us/product/' + slug + '-' + number];
}

const itemLabels = new Map([
  ['Akko MU02 Mountain Seclusion keyboard', ['Akko MU01 Keyboard']],
  ['Aluminium laptop stand · left', ['Laptop Stand']],
  ['Aluminium laptop stand · right', ['Laptop Stand']],
  ['Apple Vision Pro Travel Case', ['Apple Vision Pro']],
  ['XD Design Bizz 16', ['XD Design Bizz Backpack']],
  ['Apple Watch Ultra · first generation', ['Apple Watch Ultra']],
  ['ASUS ROG Swift PG32UCDM · 32-inch OLED', ['ASUS ROG Swift PG32UCDM']],
  ['Light grey hard carrying case', ['DualSense case']],
  ['Graphite workstation desk', ['Desk']],
  ['HomePod mini · Space Grey', ['HomePod mini']],
  ['Rolling drawer pedestal', ['IKEA HELMER']],
  ['iPhone Air · 256 GB Space Black', ['iPhone Air']],
  ['iPhone Duo · Star White', ['iPhone Duo']],
  ['Nintendo Switch 2 and dock', ['Nintendo Switch 2']],
  ['Nintendo Switch 2 Pro Controller', ['Switch 2 Pro Controller']],
  ['PlayStation 5 DualSense Edge', ['DualSense Edge']],
  ['PlayStation 5 Slim Digital Edition · 1 TB', ['PlayStation 5']],
  ['Secretlab XL gaming chair', ['Secretlab TITAN Evo']],
  ['Watch charging stand', ['Charging Stand']],
  ['ALEX black-brown desk', ['IKEA ALEX']],
  ['ELLOVEN anthracite bamboo riser', ['IKEA ELLOVEN']],
  ['LEGO Art Mona Lisa 31213 retail box', ['Mona Lisa', 'LEGO Art Mona Lisa · 31213']],
  ['LEGO Bouquet of Pink Roses 10374 retail box', ['Bouquet of Pink Roses', 'LEGO Botanicals Bouquet of Pink Roses · 10374']],
  ['LEGO Plum Blossom 10369', ['Plum Blossom', 'LEGO Botanicals Plum Blossom · 10369']],
  ['Nintendo Switch Lite box', ['Nintendo Switch Lite']],

  ['All Might · ABYstyle SFC #003', ['All Might', 'My Hero Academia · ABYstyle SFC #003']],
  ['FJÄLLBO 100 × 136 cm', ['IKEA FJÄLLBO']],
  ['bin-hardware', ['Storage bin']],
  ['iPhone 4s, Black', ['iPhone 4S · Black']],
  ['iPhone 4s, White', ['iPhone 4S · White']],
  ['iPhone 6, Gold', ['iPhone 6']],
  ['iPhone 7, Silver', ['iPhone 7']],
  ['iPhone X, Space Gray', ['iPhone X']],
  ['iPhone XR, White', ['iPhone XR']],
  ['LEGO Battle Bus 77073', ['Battle Bus', 'LEGO Fortnite Battle Bus · 77073']],
  ['LEGO Bonsai Tree 10281', ['Bonsai Tree', 'LEGO Bonsai Tree · 10281']],
  ['LEGO Halloween Pumpkin 40697', ['Halloween Pumpkin', 'LEGO Halloween Pumpkin · 40697']],
  ['LEGO Himeji Castle 21060', ['Himeji Castle', 'LEGO Architecture Himeji Castle · 21060']],
  ['LEGO Hogwarts Castle and Grounds 76419', ['Hogwarts Castle', 'LEGO Harry Potter Hogwarts Castle and Grounds · 76419']],
  ['LEGO Horizon Tallneck 76989', ['Tallneck', 'LEGO Horizon Forbidden West: Tallneck · 76989']],
  ['LEGO Peely Bone 77072', ['Peely Bone', 'LEGO Fortnite Peely Bone · 77072']],
  ['LEGO Supply Llama 77071', ['Supply Llama', 'LEGO Fortnite Supply Llama · 77071']],
  ['LEGO Thor’s Hammer 76209', ['Thor’s Hammer', 'LEGO Marvel Thor’s Hammer · 76209']],
  ['LEGO Valentine Lovebirds 40522', ['Valentine Lovebirds', 'LEGO Valentine Lovebirds · 40522']],
  ['Mai Sakurajima · Taito Coreful', ['Mai Sakurajima', 'Taito Coreful figure']],
  ['Maomao · Vivit Hunting', ['Maomao', 'Vivit Hunting figure']],
  ['PlayStation 4 Pro', ['PlayStation 4 Pro', '500 Million Limited Edition']],
  ['Switch 2 Zelda case', ['The Legend of Zelda: Ocarina of Time']],

  ['Black matted picture frame', ['Picture Frame']],
  ['Cyberpunk 2020 · The Second Edition', ['Cyberpunk 2020', 'The Second Edition']],
  ['Daffy Duck plush', ['Baby Daffy', 'Looney Tunes Baby Daffy Duck plush']],
  ['Deadnauts', ['Deadnauts', 'Comic by Andrew Zakolodny']],
  ['Elden Ring · The Lands Between', ['Elden Ring · Vol. I', 'Books of Knowledge · The Lands Between']],
  ['Elden Ring · Shards of the Shattering', ['Elden Ring · Vol. II', 'Books of Knowledge · Shards of the Shattering']],
  ['Elden Ring · Shadow of the Erdtree', ['Elden Ring · Vol. III', 'Books of Knowledge · Shadow of the Erdtree']],
  ['funko-custom-pair', ['Funko Pop! Yourself']],
  ['Jeff · Incognito Dolphin', ['Jeff', 'Incognito Dolphin']],
  ['Johnny Silverhand · Dark Horse Deluxe', ['Johnny Silverhand', 'Dark Horse Deluxe figure']],
  ['LEGO Ideas Love Birds 21365', ['Love Birds', 'LEGO Ideas Love Birds · 21365']],
  ['LEGO Minecraft The Crafting Table 21265', ['The Crafting Table', 'LEGO Minecraft The Crafting Table · 21265']],
  ['Miana · Black Cat Witch', ['Miana', 'JOTOYS Black Cat Witch']],
  ['Polar bear plush', ['Ice Bear', 'We Bare Bears plush']],
  ['Little orange tabby', ['Bitrise Plushie']],
  ['White lucky cat', ['RevenueCat Plushie']],

  ['Black fabric bin', ['IKEA DRÖNA box · black']],
  ['Grey fabric bin', ['IKEA DRÖNA box · dark grey']],
  ['poster-rune', ['Elden Ring · Battlefield of the Fallen']],
  ['poster-sorcerer', ['Jujutsu Kaisen · The Six Eyes']],
  ['poster-titan', ['Attack on Titan · Eren Yeager']],
  ['poster-miku', ['Hatsune Miku · Projection']],
  ['poster-purple-poster', ['Jujutsu Kaisen · Shibuya Incident']],
]);
const stories = new Map([
  ['Apple Vision Pro Travel Case', '“Best investment ever.”'],
  ['ASUS ROG Swift PG32UCDM · 32-inch OLED', 'The best monitor I’ve ever used.'],
  ['BenQ ScreenBar Halo', 'I can’t work without it anymore.'],
  ['Secretlab XL gaming chair', 'I still believe I’ll buy a Herman Miller someday.'],
  ['PlayStation 4 Pro', 'Mine is number 05823 of 50,000.'],
  ['Sony PSP-2000', 'My first console. I spent a lot of my childhood playing it.'],
  ['Coin collection', 'My partner loves collecting coins.'],
  ['Daffy Duck plush', 'I won this from a claw machine on my first try.'],
  ['Deadnauts', 'My friend made this comic.'],
  ['funko-custom-pair', 'We collected Funko Pops years ago, when they were everywhere. These days they sit on the shelf, and the custom pair still makes me laugh.'],
  ['Jeff · Incognito Dolphin', 'We love Jeff.'],
]);

export function itemPresentation(id, modelTitle) {
  const funko = id.startsWith('funko-') && /^Funko Pop! (.+) #[^#]+$/.exec(modelTitle);
  const [title, subtitle] = itemLabels.get(id) ?? (funko ? [funko[1], modelTitle] : [modelTitle]);
  return { title, subtitle, story: stories.get(id) };
}
export const assemblyOverviews = new Set(['Display desk', 'Castle display shelf', 'Printer display shelf']);

// Camera position relative to the object. Upright items use room coordinates.
// Flat items use a turntable with the face of the object toward the visitor.
export const studioViewDirections = {
  'AirPods Pro 3': [.35, .58, 1],
  '14-inch MacBook Pro · M2 Pro': [.08, .38, 1],
  '16-inch MacBook Pro · M1 Max': [-.08, .38, 1],
  'Domyos Initial Run': [.66, .55, 1],
  'Akko MU02 Mountain Seclusion keyboard': [.16, 1, .66],
  'Apple Magic Keyboard': [.18, 1, .62],
  'Apple Magic Trackpad': [.34, .86, 1],
  'Apple Vision Pro Travel Case': [-.55, .74, 1],
  'Secretlab XL gaming chair': [.95, .47, .22],
  'Apple Watch Series 3 Nike+': [.55, .32, 1],
  'Apple Watch Ultra · first generation': [.57, .47, .85],
  'ASUS ROG Swift PG32UCDM · 32-inch OLED': [.31, .12, 1],
  'BenQ ScreenBar Halo': [.22, .50, 1],
  'PlayStation 5 DualSense Edge': [.25, .48, 1],
  'HomePod mini · Space Grey': [.28, .53, 1],
  'JBL Charge 6': [.46, .22, 1],
  'Nintendo Switch 2 and dock': [.37, .30, 1],
  'Nintendo Switch 2 Pro Controller': [.26, .72, .82],
  'PlayStation 5 Slim Digital Edition · 1 TB': [1, .56, .70],
  'Nintendo Switch Lite box': [.36, .20, 1],
  'LEGO Art Mona Lisa 31213 retail box': [-1, .15, .26],
  'LEGO Plum Blossom 10369': [.32, .20, 1],

  '1562 Prague panorama': [-.09, .06, -1],
  'All Might · ABYstyle SFC #003': [-.26, .12, -1],
  'LEGO Battle Bus 77073': [.58, .34, -1],
  'LEGO Bonsai Tree 10281': [.4, .31, -1],
  'LEGO Halloween Pumpkin 40697': [.25, .27, -1],
  'LEGO Himeji Castle 21060': [.48, .82, -1],
  'LEGO Hogwarts Castle and Grounds 76419': [-.42, .68, -1],
  'LEGO Horizon Tallneck 76989': [.55, .26, -1],
  'LEGO Peely Bone 77072': [.85, .19, -1],
  'LEGO Supply Llama 77071': [-.55, .21, -1],
  'LEGO Thor’s Hammer 76209': [-.34, .46, -1],
  'LEGO Valentine Lovebirds 40522': [.2, .22, -1],
  'Mai Sakurajima · Taito Coreful': [-.39, .14, -1],
  'Maomao · Vivit Hunting': [-.20, .14, -1],
  'PlayStation 4 Pro': [1, .34, -.59],
  'Switch 2 Zelda case': [.38, .16, -1],
  'Xbox Series S': [-.42, .42, -1],

  'Daffy Duck plush': [-.96, .22, .40],
  'Coin collection': [-1, 1.16, -.08],
  'funko-custom-pair': [-1, .17, -.16],
  'Polar bear plush': [-1, .18, -.27],
  'Jeff · Incognito Dolphin': [-1, .23, .23],
  'Johnny Silverhand · Dark Horse Deluxe': [-1, .22, .21],
  'LEGO Ideas Love Birds 21365': [-1, .15, -.22],
  'Miana · Black Cat Witch': [-1, .18, -.30],
  'LEGO Minecraft The Crafting Table 21265': [-1, .65, .25],
  'Little orange tabby': [-1, .20, .23],
  'White lucky cat': [-1, .22, -.24],
  'Dyson Humidify+Cool': [-.93, .17, .38],
  'XD Design Bizz 16': [.82, .34, -.63],
};

// For books and boxes the printed covers use different local axes. Record
// the top edge in room space. Handsets use the long axis of their own stand.
export function studioTop(id) {
  if (/^(iPhone |iPod |LG |Motorola |Nokia |Siemens |Samsung |Sony |Apple Watch Series )/.test(id)) return 'device';
  if (/^(Elden Ring · |Deadnauts$|Cyberpunk 2020 · )/.test(id)) return [0, 0, -1];
  if (id === 'The Art of Junji Ito · Twisted Visions') return [0, 0, 1];
  if (id === 'Pikachu Knitting Kit') return [-.105, 0, -.995];
  if (id === 'LEGO Bouquet of Pink Roses 10374 retail box') return [0, 0, -1];
}

export function inspectionIdentity(node) {
  const extra = node.userData.item;
  const identity = typeof extra === 'string' ? { id: extra } : extra;
  switch (identity?.id) {
    case 'Small LEGO flower pedestal':
      return;
    case 'BenQ ScreenBar Halo':
    case 'BenQ ScreenBar Halo control puck':
      return { id: 'BenQ ScreenBar Halo', merge: true };
    case 'Corength TS 900':
      return node.children.some(child => (child.userData.item?.id ?? child.userData.item) === 'Tower and exercise equipment')
        ? undefined
        : identity;
    case 'Tower and exercise equipment':
    case 'Upright wordmark':
      return { id: 'Corength TS 900', merge: true };
    case 'Book with dark jacket':
      return { id: 'Book stack', merge: true };
    case 'Printed kit lid':
    case 'White and yellow illustrated kit':
      return { id: 'White and yellow illustrated kit', merge: true };
    default:
      return identity;
  }
}
