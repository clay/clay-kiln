import _ from 'lodash';

/**
 * keep `existing` if it still equals `value`, otherwise make a fresh copy of `value`
 * @param  {*} value
 * @param  {*} existing
 * @return {*}
 */
export function reuseOrCopy(value, existing) {
  return _.isEqual(value, existing) ? existing : _.cloneDeep(value);
}

/**
 * reuseOrCopy for every key of `values`, against the same key in `existing`
 * note: keys are uris, which contain dots, so they are never used as lodash paths
 * @param  {object} values
 * @param  {object} [existing]
 * @return {object} the same keys as `values`, in the same order
 */
export function reuseOrCopyEach(values, existing) {
  return _.mapValues(values, (value, key) => reuseOrCopy(value, existing ? existing[key] : undefined));
}
