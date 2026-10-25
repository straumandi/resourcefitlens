// Example user workload for the ResourceFitLens k6 contract (docs/WORKLOADS.md).
// The runner injects the variant under test as __ENV.TARGET and owns options/summary.
import http from 'k6/http';
import { check } from 'k6';

// Runs once per k6 run, before the measured scenario; excluded from measured counters.
export function setup() {
  const warm = http.get(`${__ENV.TARGET}/health`);
  return { items: [1, 2, 3], ready: warm.status === 200 };
}

// One iteration: a quote request followed by a checkout request.
export default function (data) {
  const item = data.items[__ITER % data.items.length];
  const quote = http.get(`${__ENV.TARGET}/work?item=${item}`, { tags: { step: 'quote' } });
  check(quote, { 'quote ok': (r) => r.status === 200 });
  const order = http.get(`${__ENV.TARGET}/work?checkout=${item}`, { tags: { step: 'checkout' } });
  check(order, { 'checkout ok': (r) => r.status === 200 });
}
