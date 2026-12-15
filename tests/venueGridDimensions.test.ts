import {describe,it,expect} from 'vitest';
import {createVenueLayout,venueGridDimensions,resizeVenueLayout,validateVenueLayout,placeVenueCell} from '@/domain/venueLayout';
describe('adaptive hall layout controls',()=>{
 it('changes four tables from two rows to one without losing tables',()=>{const layout=createVenueLayout(4),size=venueGridDimensions(layout,4,'rows',-1)!;expect(size).toEqual({columns:4,rows:1});expect(validateVenueLayout(resizeVenueLayout(layout,size.columns,size.rows,4),4)).toEqual([]);});
 it('preserves room for the desk and rejects impossible grid dimensions',()=>{const layout=placeVenueCell(createVenueLayout(5),'desk',8);const size=venueGridDimensions(layout,5,'rows',-2)!;expect(size).toEqual({columns:6,rows:1});expect(validateVenueLayout(resizeVenueLayout(layout,size.columns,size.rows,5),5)).toEqual([]);expect(venueGridDimensions(layout,5,'rows',-3)).toBeNull();});
});
