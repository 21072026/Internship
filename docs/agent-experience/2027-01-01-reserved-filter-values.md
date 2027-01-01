# A reserved filter value has two readers (2027-01-01)

A value added to the stage filter of `/admin/candidates` beside the stages (`unassigned`, `overdue`, `quiet`)
is read by the select and by the chip above the list. The chip falls back to the stage label and then shows
the raw key. Assert the chip's text in the spec of every new value.
