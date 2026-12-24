// What a dragged card carries to the timeline.
export function dragData(event, payload) {
  event.dataTransfer.setData("application/x-openedit", JSON.stringify(payload));
  event.dataTransfer.effectAllowed = "copy";
}
