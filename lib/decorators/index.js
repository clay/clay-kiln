import _ from 'lodash';
import hashSum from 'hash-sum';
import delegate from 'delegate';
import { findAll, create, insertAfter } from '@nymag/dom';
import Vue from 'vue';
import { isLayout } from 'clayutils';
import store from '../core-data/store';
import { getData } from '../core-data/components';
import { refAttr, overlayClass } from '../utils/references';
import { getComponentNodes } from '../utils/walker';
import { getLayout } from '../utils/component-elements';
import { addSelector } from './select';
import addPlaceholder from './placeholders';
import addComponentList from './component-list';
import addComponentProp from './component-prop';
import addReorderability from './complex-list';
import addFocus from './focus';
import { canDefer, deferDecoration, forget } from './deferred';
import logger from '../utils/log';

const log = logger(__filename),
  linkKillers = {};

/**
 * add checksum for more accurate dom diffing when re-rendering components
 * note: checksum is based on component data
 * @param  {string} uri
 * @param  {Element} el
 */
function addDiffingChecksum(uri, el) {
  const data = getData(uri),
    hash = hashSum(data);

  el.setAttribute('data-checksum', hash);
}

/**
 * add iframe overlays to any iframes inside a component
 * this blocks those iframes from capturing the clicks,
 * which allows us to preview embeds and videos while editing them
 * @param {Element} el
 */
function addIframeOverlays(el) {
  const iframes = findAll(el, 'iframe'),
    iframesWithoutOverlays = _.filter(iframes, iframe => !iframe.classList.contains(overlayClass));

  _.each(iframesWithoutOverlays, (iframe) => {
    let overlay = create('<div data-ignore class="iframe-overlay-div"></div>');

    insertAfter(iframe, overlay);
    iframe.classList.add(overlayClass);
  });
}

/**
 * kill all links in components
 * this allows users to edit components that contain links, and not be constantly redirected
 * note: right click + 'open in new tab' allows users to navigate those links
 * note: added once per component, since the handlers match every element of it
 * @param {string} uri
 */
function addLinkKiller(uri) {
  if (linkKillers[uri]) {
    return;
  }

  linkKillers[uri] = true;
  // note: this catches link clicks across components, so multiple handlers
  // might be fired when clicking a link. This is fine, since it's just doing preventDefault
  delegate(document.body, `[${refAttr}="${uri}"] a`, 'click', e => e.preventDefault());
  // make sure to also kill links that are the root element of a component!
  // (note: links can be the root element of a component, but don't put inline fields inside <a> tags, obvs)
  delegate(document.body, `a[${refAttr}="${uri}"]`, 'click', e => e.preventDefault());
}

/**
 * add decorators to individual component fields
 * e.g. child elements with `data-editable` or `data-placeholder`
 * @param {string} uri
 * @param {Element} el
 */
function addFieldDecorators(uri, el) {
  const editableNodes = getComponentNodes(el, 'editable'),
    placeholderNodes = getComponentNodes(el, 'placeholder'),
    reorderableNodes = getComponentNodes(el, 'reorderable');

  // add placeholders
  _.each(editableNodes, addPlaceholder.bind(null, uri));
  _.each(placeholderNodes, addPlaceholder.bind(null, uri));

  // add component lists / props
  _.each(editableNodes, addComponentList.bind(null, uri));
  _.each(editableNodes, addComponentProp.bind(null, uri));

  // add focus handler
  _.each(editableNodes, addFocus.bind(null, uri));

  _.each(reorderableNodes, addReorderability.bind(null, uri));
}

/**
 * decorate a single component element
 * add selector, placeholders, etc
 * note: make sure you decorate ALL elements of a component instance on the page
 * @param  {string} uri
 * @param {Element} el
 */
export function decorate(uri, el) {
  const path = isLayout(uri) ? 'state.layout.data' : `state.components['${uri}']`;

  // an element that was waiting for decoration is decorated now
  forget(el);

  if (!_.get(store, path)) {
    // warn if we try to decorate a component that doesn't have data in the store for some reason
    log.warn(`No data in the store for ${uri}!`, { action: 'decorate', uri });
  } else {
    // otherwise, decorate normally
    addLinkKiller(uri);
    addDiffingChecksum(uri, el);
    addSelector(uri, el);
    addIframeOverlays(el);
    addFieldDecorators(uri, el);
  }
}

/**
 * get every element of every component in the store, except the layout and kiln itself
 * @param  {object} components
 * @param  {string} layoutURI
 * @return {object[]} `{ uri, el }`, in document order
 */
function getComponentElements(components, layoutURI) {
  return _.reduce(findAll(`[${refAttr}]`) || [], (result, el) => {
    const uri = el.getAttribute(refAttr);

    if (uri !== layoutURI && !_.includes(uri, 'clay-kiln') && _.has(components, [uri])) {
      result.push({ uri, el });
    }

    return result;
  }, []);
}

/**
 * decorate components within a screen of the viewport now, and the rest soon after
 * @param {object[]} elements `{ uri, el }`, in document order
 */
function decorateNearViewportFirst(elements) {
  const viewportHeight = window.innerHeight,
    margin = viewportHeight,
    // read every position before decorating anything, so the page lays out once
    isNear = _.map(elements, ({ el }) => {
      const rect = el.getBoundingClientRect();

      return rect.bottom >= -margin && rect.top <= viewportHeight + margin;
    }),
    later = _.reject(elements, (item, index) => isNear[index]);

  // waiting components keep the editing styles (e.g. position: relative) and lose their links now
  _.each(later, ({ uri, el }) => {
    el.classList.add('component-selector-wrapper');
    addLinkKiller(uri);
  });
  deferDecoration(later, decorate, margin);
  _.each(_.filter(elements, (item, index) => isNear[index]), ({ uri, el }) => decorate(uri, el));
}

/**
 * decorate all components on the page
 * note: this is called when the page initially loads, NOT when individual components reload
 * note: this also decorates the layout. components far from the viewport are decorated
 * shortly afterwards, where the browser supports IntersectionObserver
 */
export function decorateAll() {
  const components = _.get(store, 'state.components'),
    layout = getLayout();

  // decorate the layout specifically, as the <html> tag won't be found by dom.findAll()
  decorate(layout.uri, layout.el);

  if (components) {
    const elements = getComponentElements(components, layout.uri);

    if (canDefer()) {
      decorateNearViewportFirst(elements);
    } else {
      _.each(elements, ({ uri, el }) => decorate(uri, el));
    }
  }

  // call vanity mutation after the decorators near the viewport have finished
  Vue.nextTick(() => store.commit('FINISHED_DECORATING'));
}
