// Passwords that attackers try first (from the well-known leaked-password
// lists), kept in the code so checking needs no outside service. Compared in
// lower case, and also with trailing digits and symbols removed, so
// "Password123!" matches "password".
const COMMON = new Set([
  'password', 'passw0rd', 'p4ssword', 'passwort', 'salasana', 'salasana1', 'qwerty', 'qwertyuiop', 'qwertyui',
  'qwerty123', 'qwertz', 'asdfgh', 'asdfghjkl', 'asdfghjk', 'zxcvbnm', 'zxcvbnmasd', '1qaz2wsx', '1q2w3e4r',
  '1q2w3e4r5t', 'qazwsx', 'qazwsxedc', 'abcdefgh', 'abcdefghij', 'abcd1234', 'letmein', 'letmein123',
  'welcome', 'welcome1', 'welcome123', 'admin', 'administrator', 'adminadmin', 'administrator1', 'root',
  'rootroot', 'changeme', 'changeit', 'secret', 'secretpassword', 'default', 'master', 'masterkey', 'login',
  'loginlogin', 'monkey', 'dragon', 'football', 'baseball', 'basketball', 'iloveyou', 'ilovegod', 'sunshine',
  'princess', 'superman', 'batman', 'starwars', 'trustno1', 'whatever', 'freedom', 'shadow', 'michael',
  'jennifer', 'charlie', 'mustang', 'access', 'hello', 'helloworld', 'hello123', 'summer', 'winter', 'spring',
  'autumn', 'jumala', 'suomi', 'suomi123', 'helsinki', 'tampere', 'kissa123', 'kalevala', 'testtest',
  'test1234', 'testing123', 'testpassword', 'mypassword', 'mypassword1', 'myworkschedule', 'schedule',
  'schedule1', 'workschedule', 'bartender', 'bar12345', 'barbarbar', 'passpass', 'passwordpassword',
  'password1234', 'trustno1', 'lovelove', 'googlegoogle', 'computer', 'internet', 'samsung', 'ginger',
  'cheese', 'pepper', 'killer', 'hunter', 'hunter2', 'liverpool', 'chelsea', 'arsenal', 'manutd'
])

const isCommonPassword = (password) => {
  const lower = password.toLowerCase()
  return COMMON.has(lower) || COMMON.has(lower.replace(/[^a-z]+$/, ''))
}

module.exports = { isCommonPassword }
