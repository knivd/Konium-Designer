"""mk.py out.u3d: any small mesh saved as U3D by pymeshlab (ref.sh has the library convert another file in its place)."""
import numpy as np, pymeshlab, sys
v = np.array([[0,0,0],[10,0,0],[10,6,0],[0,6,0],[0,0,2],[10,0,2],[10,6,2],[0,6,2]], dtype=np.float64)
f = np.array([[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]], dtype=np.int32)
ms = pymeshlab.MeshSet()
ms.add_mesh(pymeshlab.Mesh(v, f), 'box')
ms.save_current_mesh(sys.argv[1])
print('saved')
