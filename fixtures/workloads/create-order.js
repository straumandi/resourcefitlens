// One measured iteration sends a JSON order to the runner-provided target.
import http from 'k6/http';
import { check } from 'k6';

export default function () {
  const body = JSON.stringify({ item: 'example', quantity: 1 });
  const response = http.post(`${__ENV.TARGET}/work`, body, {
    headers: { 'Content-Type': 'application/json' },
  });
  check(response, {
    'order status is 200': (r) => r.status === 200,
    'response confirms success': (r) => r.json('ok') === true,
  });
}
