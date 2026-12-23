import axios from 'axios';
import * as moment from 'moment';

// HYBSCORE api/kantar-core/v1: istek gövdeleri JSON'dur. Oturum belirteci (JWT) her istekte DataSource tarafından
// "Authorization: Bearer ..." başlığıyla verilir; oturum yenilenince eski belirteç kalmasın diye varsayılan başlık yoktur.
const instance = axios.create({
  headers: {
    'Content-type': 'application/json; charset=utf-8',
    'Accept': 'application/json; charset=utf-8'
  }

});

function handleDates(body: any) {
  if (body === null || body === undefined || typeof body !== 'object') {
    return body;
  }
  if (!Array.isArray(body)) { return body; }
  body.forEach(function (item) {
    for (const key of Object.keys(item)) {
      const value = item[key];
      const isDate = moment(value, 'DD-MM-YYYY', true).isValid();
      if (isDate) {
        item[key] = new Date(value);
      } else if (typeof value === 'object') {
        handleDates(value);
      }
    }
  });
}

instance.interceptors.response.use(function (response) {
  if (response.data && response.data.data !== undefined) {
    handleDates(response.data.data);
  }
  return response;
}, function (error) {
  return Promise.reject(error);
});

instance.defaults.responseEncoding = 'utf8'; // default

export default instance;
