#ifndef HERB_PRISM_WALK_H
#define HERB_PRISM_WALK_H

#include <prism.h>
#include <stdbool.h>

bool herb_prism_walk(const pm_node_t* root, pm_visit_callback_t visitor, void* data);
bool herb_prism_walk_children(const pm_node_t* root, pm_visit_callback_t visitor, void* data);

#endif
