'use strict';

// Reading and setting a key of a plain object that holds user text as keys (field
// names, deponents, exhibits, accounts). A key such as __proto__ or constructor
// is then an own key like any other, and the object stays plain JSON.

const own = (obj, key) => (Object.hasOwn(obj, key) ? obj[key] : undefined);

function put(obj, key, value) {
  Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
  return value;
}

// Sets a key to its latest entry and keeps every entry, in order, in its values,
// so a screen can show each value with its PC, user and time (T0.10).
function putLatest(obj, key, entry) {
  const values = own(obj, key) ? obj[key].values : [];
  values.push(entry);
  return put(obj, key, { ...entry, values });
}

module.exports = { own, put, putLatest };
