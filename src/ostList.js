/*
 * Playlist du musée.
 *
 * Toutes les pistes ci-dessous sont sous licence libre (OpenGameArt.org) :
 * elles peuvent être diffusées sur le site public tant que les crédits restent affichés.
 *
 * Pour ajouter tes propres morceaux : dépose le fichier (mp3 conseillé, 128 kb/s)
 * dans public/audio/ost/ puis ajoute une ligne ici. N'ajoute que des fichiers
 * que tu as le droit de diffuser publiquement.
 */
export const OST = [
  { src: '/audio/ost/libertaires.mp3', title: 'Pirates libertaires', author: 'Komiku', license: 'CC0', mood: 'Départ en mer', ambience: 'day' },
  { src: '/audio/ost/orchestra.mp3', title: "Pirate's Orchestra", author: 'Dizzy Crow', license: 'CC0', mood: 'Grand large', ambience: 'day' },
  { src: '/audio/ost/chest.mp3', title: 'Chest of Adventure', author: 'Eldritch Grim', license: 'CC0', mood: 'Chasse au trésor', ambience: 'day' },
  { src: '/audio/ost/blackmoor.mp3', title: 'Blackmoor Tides', author: 'JaidynReiman', license: 'CC-BY 3.0', mood: 'Bataille navale' },
  { src: '/audio/ost/mutiny.mp3', title: 'Mutiny', author: 'migfus20', license: 'CC-BY 4.0', mood: 'Abordage' },
  { src: '/audio/ost/merchants.mp3', title: 'Merchants and Sea Salt', author: 'nbjdlukasabsolute', license: 'CC0', mood: 'Port marchand', ambience: 'sunset' },
  { src: '/audio/ost/treasure.mp3', title: 'Treasure Hunter', author: 'Bo Jingles', license: 'CC0', mood: 'Île mystérieuse', ambience: 'sunset' },
  { src: '/audio/ost/tune.mp3', title: 'Pirate Game Tune', author: 'joaquinton', license: 'CC0', mood: 'Taverne', ambience: 'sunset' },
];

/*
 * Albums officiels de la bande originale, lus via le lecteur intégré de Spotify
 * (la musique est diffusée par Spotify : rien n'est hébergé sur le site).
 * Pour en ajouter un : l'identifiant est la fin de l'URL open.spotify.com/album/<id>.
 */
export const OFFICIAL_ALBUMS = [
  { id: '3e3bVLPrES1o1X0rN4Oiyu', title: 'Music Material', sub: 'La toute première OST · East Blue' },
  { id: '0DyIQWyWWthQ3f9xRP1hXa', title: 'Wanokuni', sub: 'Le pays des samouraïs' },
  { id: '5TJfNiOc6SOovMzR3rsOga', title: 'Egghead', sub: "L'île du futur" },
];
