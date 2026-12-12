import DOMPurify from 'dompurify';
import parse, { attributesToProps, domToReact, Element, type DOMNode, type HTMLReactParserOptions } from 'html-react-parser';
import { createElement, type ReactNode } from 'react';

const sanitization = { ADD_ATTR: ['target', 'rel', 'webkitdirectory', 'form'], FORBID_TAGS: ['script', 'iframe', 'object'] };

export function putMarkup(element: Element | HTMLElement, markup: string) {
  if (element instanceof HTMLElement) element.innerHTML = DOMPurify.sanitize(markup, sanitization);
  return markup;
}

const parserOptions: HTMLReactParserOptions = {
  replace(node) {
    if (!(node instanceof Element) || node.name !== 'select') return;
    const options = node.children.filter((child): child is Element => child instanceof Element && child.name === 'option');
    const chosen = options.find(option => 'selected' in option.attribs);
    const properties = attributesToProps(node.attribs);
    if (chosen) properties.defaultValue = chosen.attribs.value ?? chosen.children.map(child => 'data' in child ? child.data : '').join('');
    for (const option of options) delete option.attribs.selected;
    return createElement('select', properties, domToReact(node.children as DOMNode[], parserOptions));
  },
};

export function renderMarkup(markup: string): ReactNode {
  return parse(DOMPurify.sanitize(markup, sanitization), parserOptions);
}
