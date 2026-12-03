import _ from 'lodash';
import { replaceVersion, isComponent } from 'clayutils';
import { UPDATE_PAGE, REVERT_PAGE, IS_PUBLISHING } from './mutationTypes';
import { UPDATE_PAGE_STATE } from '../page-state/mutationTypes';
import { UPDATE_COMPONENT } from '../component-data/mutationTypes';
import deepReduce from '../utils/deep-reduce';
import {
  save, create, getObject, removeText, remove, getHTML, getMeta
} from '../core-data/api';
import { add as addToQueue } from '../core-data/queue';
import {
  pagesRoute, refProp, htmlExt, editExt, urisRoute, scheduleRoute
} from '../utils/references';
import { encode } from '../utils/buffer';
import { uriToUrl, urlToUri } from '../utils/urls';
import logger from '../utils/log';

/**
 * @module page-data
 */

// saving these paths should NOT trigger a re-render of the page
const log = logger(__filename),
  internalPageProps = [
    'layout',
    'customUrl',
    'url',
    'urlHistory'
  ];

/**
 * iterate through the paths we're saving
 * if one of them ISN'T in the internalPageProps, we should re-render
 * @param  {array} paths
 * @return {boolean}
 */
function shouldRender(paths) {
  return !!_.find(paths, path => !_.includes(internalPageProps, path));
}

function logSaveError(uri, e, data, snapshot, store) { // eslint-disable-line
  log.error(`Error saving page: ${e.message}`, { action: 'savePage', uri });
  store.dispatch('showSnackbar', { type: 'error', message: 'Changes made to current page were not saved!' });
  store.dispatch('showSnackbar', {
    message: 'Error saving page',
    action: 'Retry',
    onActionClick: () => store.dispatch('savePage', data, snapshot)
  });
}

/**
 * save the page, then re-render the page areas that changed
 * @param  {string} uri
 * @param  {object} data whole page data to save
 * @param  {object} oldData page data to revert to if the save fails
 * @param  {object} store
 * @param  {boolean} [snapshot]
 * @param  {array} paths page properties that changed
 * @return {Promise<boolean>} whether the page saved
 */
function queuePageSave(uri, data, oldData, store, {snapshot, paths}) { // eslint-disable-line
  const rerender = shouldRender(paths);

  return addToQueue(save, [uri, data, true], 'save')
    .then(() => {
      // note: we don't care about the data we got back from the api
      store.commit(UPDATE_PAGE, data);

      // only page areas need the page's html; saving the url or layout re-renders nothing
      if (!rerender) {
        return true;
      }

      // the save worked even if re-rendering fails, so keep the saved data: reverting it here
      // would let the next page save write the old data back
      return getHTML(uri)
        .then(html => store.dispatch('render', {
          uri, html, snapshot, paths
        }))
        .catch((e) => {
          log.error(`Error rendering page after saving: ${e.message}`, { action: 'savePage', uri });
          store.dispatch('showSnackbar', 'Saved, but the page did not refresh. Reload to see the change.');
        })
        .then(() => true);
    }, (e) => {
      store.commit(REVERT_PAGE, oldData);
      logSaveError(uri, e, data, snapshot, store);

      return (rerender ? store.dispatch('render', {
        uri, html: document, snapshot, paths
      }) : Promise.resolve()).then(() => false);
    });
}

/**
 * save a page's data, re-rendering the page areas that changed
 * note: a failed save is reverted and shown to the editor here, so this resolves instead of rejecting
 * (many callers continue without catching); callers that need to know check the result
 * @param  {object} store
 * @param  {*} data  to save
 * @param {boolean} [snapshot] false if we're undoing/redoing
 * @return {Promise<boolean>} whether the page saved
 */
export function savePage(store, data, snapshot) {
  let forceRender = data.forceRender || false;

  delete data.forceRender;

  const oldData = _.get(store, 'state.page.data'),
    dataToSave = _.assign({}, oldData, data),
    uri = _.get(store, 'state.page.uri'),
    // figure out what properties we've changed
    // (note: this does a shallow comparison, not deep)
    paths = _.reduce(data, (result, val, key) => _.isEqual(val, oldData[key]) && !forceRender ? result : result.concat(key), []);

  store.dispatch('startProgress', 'save');

  return queuePageSave(uri, dataToSave, oldData, store, { snapshot, paths });
}

/**
 * create a new page, then return its editable link
 * @param  {object} store
 * @param  {string} id
 * @return {Promise}
 */
export function createPage(store, id) {
  const prefix = _.get(store, 'state.site.prefix');

  store.dispatch('startProgress', 'save');

  return getObject(`${prefix}${pagesRoute}${id}`)
    .then(data => create(`${prefix}${pagesRoute}`, data))
    .then((newPage) => {
      store.dispatch('finishProgress', 'save');

      return `${uriToUrl(newPage[refProp])}${htmlExt}${editExt}`;
    })
    .catch((e) => {
      log.error(`Error creating page: ${e.message}`, { action: 'createPage', uri: `${prefix}${pagesRoute}${id}` });
      store.dispatch('finishProgress', 'error');
      store.dispatch('showSnackbar', 'Error creating page');
      throw e;
    });
}

/**
 * set currentlyPublishing in state
 * @param  {object} store
 * @param  {boolean} isPublishing
 */
export function isPublishing(store, isPublishing = false) {
  store.commit(IS_PUBLISHING, isPublishing);
}

/**
 * manually publish the page
 * @param  {object} store
 * @param  {string} uri
 * @return {Promise}
 */
export function publishPage(store, uri) {
  const isScheduled = _.get(store, 'state.page.state.scheduled');

  let promise;

  store.dispatch('startProgress', 'published');

  // unschedule (without updating page state [yet]), then publish the page
  if (isScheduled) {
    promise = unschedulePage(store, true);
  } else {
    promise = Promise.resolve(); // do nothing
  }

  return promise.then(() => {
    return addToQueue(save, [`${replaceVersion(uri, 'published')}`], 'published')
      .then(() => getMeta(uri)) // now we update the page state, which will include the unschedule event (if applicable)
      .then(updatedState => store.commit(UPDATE_PAGE_STATE, updatedState))
      .then(() => store.dispatch('isPublishing', false));
  }).catch((e) => {
    // re-enable the publish button, and show the page's real state: the unschedule may have
    // gone through before the publish failed
    store.dispatch('isPublishing', false);
    store.dispatch('finishProgress', 'error');

    return getMeta(uri)
      .then(updatedState => store.commit(UPDATE_PAGE_STATE, updatedState), _.noop)
      .then(() => Promise.reject(e));
  });
}

/**
 * remove uri from /uris/
 * @param  {String} uri
 * @param  {Object} store
 * @return {Promise}
 */
function removeURI(uri, store) {
  const prefix = _.get(store, 'state.site.prefix');

  return removeText(`${prefix}${urisRoute}${encode(uri)}`);
}

/**
 * remove uri from /uris/
 * @param  {object} store
 * @param  {string} uri
 * @return {Promise}
 */
export function unpublishPage(store, uri) {
  const url = _.get(store, 'state.page.state.url'),
    publishedURI = urlToUri(url);

  store.dispatch('startProgress', 'published');

  return removeURI(publishedURI, store)
    .then(() => getMeta(replaceVersion(uri)))
    .then((updatedState) => {
      store.commit(UPDATE_PAGE_STATE, updatedState);
      store.dispatch('finishProgress', 'draft');
    });
}

/**
 * schedule the page to publish
 * @param  {object} store
 * @param  {string} uri
 * @param  {Date} timestamp
 * @return {Promise}
 */
export function schedulePage(store, { uri, timestamp }) {
  const prefix = _.get(store, 'state.site.prefix'),
    scheduleUri = `${prefix}${scheduleRoute}`;

  store.dispatch('startProgress', 'scheduled');

  return create(scheduleUri, {
    at: timestamp,
    publish: uriToUrl(uri)
  }).then(() => getMeta(uri))
    .then((updatedState) => {
      store.commit(UPDATE_PAGE_STATE, updatedState);
      store.dispatch('finishProgress', 'scheduled');
    });
}

/**
 * unschedule the page
 * get updated page state if the call wasn't made during a page publish
 * @param  {object} store
 * @param  {Boolean} [publishing]
 * @return {Promise}
 */
export function unschedulePage(store, publishing = false) {
  const pageUri = _.get(store, 'state.page.uri'),
    scheduledId = encode(pageUri),
    prefix = _.get(store, 'state.site.prefix'),
    scheduledUri = `${prefix}${scheduleRoute}/${scheduledId}`;

  store.dispatch('startProgress', 'unscheduled');

  return remove(scheduledUri)
    .then(() => {
      if (publishing) {
        return Promise.resolve();
      }

      // only make this call on a true unschedule event, not an unschedule during publish
      return getMeta(pageUri);
    })
    .then((updatedState) => {
      store.dispatch('finishProgress', 'unscheduled');

      if (publishing) {
        return;
      }

      store.commit(UPDATE_PAGE_STATE, updatedState);
    });
}

/**
 * whether a page property is a page area, i.e. a list of component refs
 * (urlHistory is a list of urls)
 * @param  {*} value
 * @param  {string} key
 * @return {boolean}
 */
function isPageArea(value, key) {
  return key !== 'urlHistory' && _.isArray(value) && _.every(value, ref => _.isString(ref) && isComponent(ref));
}

/**
 * remove @published from the refs and uris in published data, so it can be saved as the draft
 * @param  {*} data
 * @return {*}
 */
function toDraftData(data) {
  if (_.isString(data)) {
    return /\/_(components|pages|layouts)\//.test(data) ? data.replace(/@published/g, '') : data;
  } else if (_.isArray(data)) {
    return _.map(data, toDraftData);
  } else if (_.isPlainObject(data)) {
    return _.mapValues(data, toDraftData);
  }

  return data;
}

/**
 * save composed components one at a time, stopping at the first failure
 * note: amphora's cascading PUT also saves the child components inside each one
 * @param  {array} components composed data, each with its ref
 * @return {Promise}
 */
function saveComponentTrees(components) {
  return _.reduce(components, (chain, component) => chain.then(() => {
    return addToQueue(save, [component[refProp], _.omit(component, refProp), false], 'save');
  }), Promise.resolve());
}

/**
 * restore the draft to the published version: every page area and every component in them
 * note: the components are saved first and the page last, in one save, so a failure never leaves an area empty
 * @param  {object} store
 * @return {Promise}
 */
export function restorePage(store) {
  const uri = _.get(store, 'state.page.uri'),
    publishedUri = replaceVersion(uri, 'published');

  store.dispatch('currentlyRestoring', true);

  return Promise.all([getObject(publishedUri), getObject(`${publishedUri}.json`)])
    .then(([publishedPage, composedPage]) => {
      const draftPage = _.get(store, 'state.page.data', {}),
        // an area the published page doesn't have is emptied
        areaNames = _.union(_.keys(_.pickBy(publishedPage, isPageArea)), _.keys(_.pickBy(draftPage, isPageArea))),
        areas = _.zipObject(areaNames, _.map(areaNames, name => toDraftData(publishedPage[name] || []))),
        components = toDraftData(_.flatMap(areaNames, name => composedPage[name] || []));

      return saveComponentTrees(components).then(() => {
        // the store must match what was saved, child components included, or the next edit saves the old data again
        deepReduce({}, components, (ref, data) => store.commit(UPDATE_COMPONENT, { uri: ref, data }));

        return savePage(store, _.assign({ forceRender: true }, areas));
      });
    })
    .then((saved) => {
      if (!saved) {
        throw new Error('the page did not save');
      }

      // logs the restore in the page's history, which marks the draft as matching the published page
      return store.dispatch('updatePageList')
        .catch(e => log.error(`Error logging page restore: ${e.message}`, { action: 'restorePage', uri }));
    })
    .then(() => store.dispatch('currentlyRestoring', false), (e) => {
      store.dispatch('currentlyRestoring', false);
      log.error(`Error restoring page: ${e.message}`, { action: 'restorePage', uri });

      return Promise.reject(e);
    });
}
