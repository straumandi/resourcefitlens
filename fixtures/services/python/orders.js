// User k6 workload for the Python order service (docs/WORKLOADS.md): list then fetch an order.
import http from 'k6/http';
import { check } from 'k6';

export default function () {
  const list = http.get(`${__ENV.TARGET}/orders`, { tags: { step: 'list' } });
  check(list, { 'list ok': (r) => r.status === 200 });
  const one = http.get(`${__ENV.TARGET}/orders/${__ITER % 10}`, { tags: { step: 'order' } });
  check(one, { 'order ok': (r) => r.status === 200 });
}
