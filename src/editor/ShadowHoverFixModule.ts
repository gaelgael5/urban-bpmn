/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The drawing lives in a shadow root, where `document.elementFromPoint`
 * answers the host element (`<urban-bpmn>`) rather than the shape under
 * the pointer. diagram-js relies on it (`HoverFix`) to find what a drag
 * started without the mouse — from the keyboard, like Ctrl + D or a
 * tool key — is hovering: without this module, the click that should
 * end such a drag places nothing until the pointer crosses an edge.
 * The lookup asks the root node of the drawing instead: its shadow
 * root, or the document when it is not in one.
 */

function ShadowHoverFix(this: any, injector: any, canvas: any) {
  const hoverFix = injector.get('hoverFix', false);

  if (!hoverFix) {
    return;
  }

  hoverFix._findTargetGfx = (event: Event) => {
    if (!(event instanceof MouseEvent)) {
      return undefined;
    }

    const rootNode: any = canvas.getContainer().getRootNode();
    const finder = typeof rootNode.elementFromPoint === 'function' ? rootNode : document;
    const target: Element | null = finder.elementFromPoint(event.clientX, event.clientY);

    return (target && target.closest('svg, .djs-element')) || undefined;
  };
}

ShadowHoverFix.$inject = [ 'injector', 'canvas' ];

export default {
  __init__: [ 'ubShadowHoverFix' ],
  ubShadowHoverFix: [ 'type', ShadowHoverFix ]
};
