// Explicit hints take priority. Guess only when the whole noun is familiar.
const nouns = {
  photo: /^(photos?|pictures?|images?|camera roll)$/,
  cache: /^(cache|cached copy|memory cache|ram|memory|chip)$/,
  disk: /^(disk|hard drive|hard disk|disk drive|storage|hdd)$/,
  computer: /^(computer|laptop|browser|client|pc)$/,
  server: /^(server|servers|web server|file server|server rack)$/,
  cloud: /^(cloud|cloud storage)$/,
  letter: /^(email|mail|message|letter|envelope)$/,
  clock: /^(time|clock|waiting time)$/,
  book: /^(book|textbook|manual)$/,
  file: /^(file|document|pdf|page)$/,
};
export type Picture = keyof typeof nouns;
export function pictureFor(label: string): Picture | undefined {
  const key = label.trim().toLowerCase().replace(/[-_]/g, " ");
  return (Object.keys(nouns) as Picture[]).find(name => nouns[name].test(key));
}
